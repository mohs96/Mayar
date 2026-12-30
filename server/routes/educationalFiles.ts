import crypto from 'node:crypto';
import express, { Response, Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ALLOWED_EXTENSIONS_LIST,
  buildR2ObjectKey,
  CONTROL_CHARS_RE,
  EDUCATIONAL_FILE_RULES,
  EducationalFileCategory,
  isCanonicalMimeForRecord,
  isValidR2ObjectKey,
  SAFE_UUID_RE,
  validateDeclaredFile,
  verifyCompletedFileIntegrity,
  verifyMagicHeader,
} from '../lib/fileValidator';
import {
  createPresignedR2DownloadUrl,
  createPresignedR2UploadUrl,
  deleteObjectFromR2,
  getR2BucketName,
  getR2ConfigurationStatus,
  headObjectInR2,
  uploadFileStreamToR2,
} from '../lib/r2Storage';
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
} from '../lib/supabaseStorage';
import { getStorageDriverStatus, headObjectWithDriver } from '../lib/storageDriver';
import { getSupabaseAdminClient } from '../lib/supabaseAdmin';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import { createRateLimiter, extractClientIp } from '../middleware/security';

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB chunks
const MAX_CHUNK_BYTES = 16 * 1024 * 1024; // 16 MB hard cap per request
const VALID_SOURCE_TYPES = new Set([
  'textbook',
  'teacher_notes',
  'ministerial',
  'worksheet',
  'solution',
  'reference',
  'other',
]);
const VALID_VISIBILITIES = new Set(['private', 'published', 'archived']);

const STAGING_ROOT_DIR = path.resolve(os.tmpdir(), 'mear-r2-staging');
if (process.env.VERCEL !== '1') {
  try {
    fs.mkdirSync(STAGING_ROOT_DIR, { recursive: true });
  } catch {
    // Ignore on read-only environments; presigned R2 uploads bypass local disk
  }
}

interface R2UploadSessionMeta {
  uploadId: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string | null;
  ownerRole: 'teacher' | 'admin';
  supabaseUserId: string | null;

  originalFileName: string;
  sanitizedFileName: string;
  fileExtension: string;
  fileCategory: EducationalFileCategory;
  canonicalMime: string;
  declaredBytes: number;
  receivedBytes: number;
  chunkCount: number;

  // Classification & metadata
  title: string;
  description: string | null;
  subjectId: string | null;
  subjectName: string;
  chapterId: string | null;
  chapterName: string | null;
  unitId: string | null;
  lessonId: string | null;
  lectureName: string | null;
  topic: string;
  sourceType: string;
  sourceName: string;
  pageNumber: number | null;
  pageRange: string | null;
  visibility: 'private' | 'published' | 'archived';

  // Optional replace target
  replaceFileId: string | null;
  replaceExpectedVersion?: number | null;

  createdAt: number;
  updatedAt: number;
}

const activeSessions = new Map<string, R2UploadSessionMeta>();
const sessionLocks = new Map<string, Promise<void>>();

const r2ChunkLimiter = createRateLimiter({
  name: 'r2_educational_chunks',
  windowMs: 60_000,
  maxRequests: 2000,
  message: 'تم إرسال عدد كبير جداً من أجزاء الرفع دفعة واحدة، يرجى التمهل لحظة.',
  keyGenerator: (req) =>
    `r2chunk:${extractClientIp(req)}:${(req as PlatformAuthenticatedRequest).platformUser?.uid || 'anon'}`,
});

function resolveConfinedPath(baseDir: string, childName: string): string {
  const resolved = path.resolve(baseDir, childName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('INVALID_STAGING_PATH');
  }
  return resolved;
}

function assertValidUuid(rawId: unknown): string {
  const clean = String(rawId || '').trim();
  if (!SAFE_UUID_RE.test(clean)) {
    throw new Error('INVALID_UUID');
  }
  return clean;
}

function getSessionPaths(uploadId: string) {
  const validId = assertValidUuid(uploadId);
  const dir = resolveConfinedPath(STAGING_ROOT_DIR, validId);
  return {
    dir,
    partPath: resolveConfinedPath(dir, 'payload.part'),
    metaPath: resolveConfinedPath(dir, 'meta.json'),
  };
}

async function loadSessionMeta(uploadId: string): Promise<R2UploadSessionMeta | null> {
  const cached = activeSessions.get(uploadId);
  if (cached) return cached;
  try {
    const { metaPath } = getSessionPaths(uploadId);
    const raw = await fs.promises.readFile(metaPath, 'utf8');
    const parsed = JSON.parse(raw) as R2UploadSessionMeta;
    activeSessions.set(uploadId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

async function persistSessionMeta(meta: R2UploadSessionMeta): Promise<void> {
  const { metaPath } = getSessionPaths(meta.uploadId);
  activeSessions.set(meta.uploadId, meta);
  await fs.promises.writeFile(metaPath, JSON.stringify(meta), 'utf8');
}

async function withSessionLock<T>(uploadId: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionLocks.get(uploadId) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  sessionLocks.set(uploadId, next);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (sessionLocks.get(uploadId) === next) {
      sessionLocks.delete(uploadId);
    }
  }
}

function cleanText(val: unknown, maxLen = 200): string {
  return String(val ?? '')
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
    .trim();
}

function cleanNullableText(val: unknown, maxLen = 200): string | null {
  const s = cleanText(val, maxLen);
  return s ? s : null;
}

function parsePageNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < 1 || num > 10000) {
    return null;
  }
  return num;
}

function parseOptionalExpectedVersion(
  raw: unknown
): { ok: boolean; value?: number | null; error?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) {
    return { ok: false, error: 'رقم الإصدار المتوقع (expectedVersion) غير صالح.' };
  }
  return { ok: true, value: num };
}

function isAdminRole(role: unknown): boolean {
  return role === 'admin' || role === 'super_admin';
}

function resolveVerifiedActorRole(
  user: PlatformAuthenticatedRequest['platformUser']
): 'teacher' | 'admin' | null {
  if (!user) return null;
  if (isAdminRole(user.role)) {
    return 'admin';
  }
  if (user.role === 'teacher') {
    return 'teacher';
  }
  return null;
}

async function pruneStaleR2Sessions(): Promise<void> {
  const now = Date.now();
  const TTL_MS = 6 * 60 * 60 * 1000;
  try {
    const entries = await fs.promises.readdir(STAGING_ROOT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_UUID_RE.test(entry.name)) continue;
      const { dir, metaPath } = getSessionPaths(entry.name);
      const stat = await fs.promises.stat(metaPath).catch(() => null);
      if (!stat || now - stat.mtimeMs > TTL_MS) {
        activeSessions.delete(entry.name);
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

if (!process.env.VERCEL) {
  const r2CleanupTimer = setInterval(() => {
    void pruneStaleR2Sessions();
  }, 30 * 60 * 1000);
  r2CleanupTimer.unref?.();
}

interface PresignUploadTokenPayload {
  uploadId: string;
  objectKey: string;
  bucket: string;
  storageProvider?: 'cloudflare_r2' | 'supabase';
  ownerUid: string;
  ownerRole: 'teacher' | 'admin';
  supabaseUserId: string | null;
  originalFileName: string;
  sanitizedFileName: string;
  fileExtension: string;
  fileCategory: EducationalFileCategory;
  canonicalMime: string;
  declaredBytes: number;
  title: string;
  description: string | null;
  subjectId: string | null;
  subjectName: string;
  textbookId: string | null;
  chapterId: string | null;
  chapterName: string | null;
  unitId: string | null;
  lessonId: string | null;
  lectureName: string | null;
  topic: string;
  sourceType: string;
  sourceName: string;
  pageNumber: number | null;
  pageRange: string | null;
  visibility: 'private' | 'published' | 'archived';
  replaceFileId: string | null;
  replaceExpectedVersion: number | null;
  exp: number;
}

function getPresignSigningSecret(): Buffer {
  const secret =
    String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
    String(process.env.SUPABASE_SECRET_KEY || '').trim() ||
    String(process.env.R2_SECRET_ACCESS_KEY || '').trim() ||
    String(process.env.SESSION_SECRET || '').trim() ||
    String(process.env.FIREBASE_PRIVATE_KEY || '').trim() ||
    'miyar-presign-ephemeral-fallback';
  return crypto.createHash('sha256').update(`mear-presign:${secret}`).digest();
}

function cleanOptionalUuid(raw: unknown): string | null {
  const val = String(raw ?? '').trim();
  return val && SAFE_UUID_RE.test(val) ? val : null;
}

async function insertEducationalFileRecordWithFallback(
  supabaseAdmin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  params: {
    title: string;
    description: string | null;
    subjectId: string | null;
    subjectName: string;
    textbookId: string | null;
    chapterId: string | null;
    chapterName: string | null;
    unitId: string | null;
    lessonId: string | null;
    lectureName: string | null;
    topic: string;
    sourceType: string;
    sourceName: string;
    originalFileName: string;
    sanitizedFileName: string;
    pageNumber: number | null;
    pageRange: string | null;
    fileCategory: EducationalFileCategory;
    fileExtension: string;
    canonicalMime: string;
    sizeBytes: number;
    checksumSha256: string | null;
    integrityVerified: boolean;
    storageProvider: 'supabase' | 'cloudflare_r2';
    r2Bucket: string;
    rawObjectKey: string;
    r2Etag: string | null;
    visibility: 'private' | 'published' | 'archived';
    actorUid: string;
    actorRole: 'teacher' | 'admin';
    uploaderName: string | null;
    supabaseUserId: string | null;
    auditMetadata: Record<string, unknown>;
  }
): Promise<{ row: Record<string, any> | null; error: any | null }> {
  const safeSubjectId = cleanOptionalUuid(params.subjectId);
  const safeTextbookId = cleanOptionalUuid(params.textbookId);
  const cleanKey = resolveSupabaseObjectPath(params.rawObjectKey);

  // Attempt canonical RPC first (atomic file insert + audit log)
  const { data: rawInsertedRow, error: rpcErr } = await supabaseAdmin.rpc(
    'edu_file_create_with_audit',
    {
      p_title: params.title,
      p_description: params.description,
      p_subject_id: safeSubjectId,
      p_subject_name: params.subjectName,
      p_chapter_id: params.chapterId,
      p_chapter_name: params.chapterName,
      p_unit_id: params.unitId,
      p_lesson_id: params.lessonId,
      p_lecture_name: params.lectureName,
      p_topic: params.topic,
      p_source_type: params.sourceType,
      p_source_name: params.sourceName,
      p_original_filename: params.originalFileName,
      p_sanitized_filename: params.sanitizedFileName,
      p_page_number: params.pageNumber,
      p_page_range: params.pageRange,
      p_file_category: params.fileCategory,
      p_file_extension: params.fileExtension,
      p_mime_type: params.canonicalMime,
      p_size_bytes: params.sizeBytes,
      p_checksum_sha256: params.checksumSha256,
      p_integrity_verified: params.integrityVerified,
      p_r2_bucket: params.r2Bucket,
      p_r2_object_key: cleanKey,
      p_r2_etag: params.r2Etag,
      p_visibility: params.visibility,
      p_actor_uid: params.actorUid,
      p_actor_role: params.actorRole,
      p_uploader_name: params.uploaderName,
      p_uploaded_by_supabase_id: params.supabaseUserId,
      p_audit_metadata: params.auditMetadata,
    }
  );

  const unwrapRpcFileRow = (raw: unknown): Record<string, any> | null => {
    if (!raw) return null;
    const candidate = Array.isArray(raw) ? raw[0] : raw;
    if (!candidate || typeof candidate !== 'object') return null;
    const rec = candidate as Record<string, any>;
    if (rec.file && typeof rec.file === 'object' && !Array.isArray(rec.file)) {
      return rec.file as Record<string, any>;
    }
    return rec;
  };

  const rpcRow = unwrapRpcFileRow(rawInsertedRow);

  if (!rpcErr && rpcRow?.id) {
    // Best-effort link of optional textbook_id / storage_key / storage_bucket columns
    const optionalPatch: Record<string, any> = {};
    if (safeTextbookId) optionalPatch.textbook_id = safeTextbookId;
    if (params.storageProvider === 'supabase') {
      optionalPatch.storage_provider = 'supabase';
      optionalPatch.storage_bucket = SUPABASE_STORAGE_BUCKET;
      optionalPatch.storage_key = cleanKey;
    }
    if (Object.keys(optionalPatch).length > 0) {
      await supabaseAdmin
        .from('educational_files')
        .update(optionalPatch)
        .eq('id', rpcRow.id)
        .then(() => undefined, () => undefined);
    }
    return { row: { ...rpcRow, ...optionalPatch }, error: null };
  }

  const errCode = String(rpcErr?.code || '').toUpperCase();
  const isMissingRpcOrSchemaMismatch =
    errCode === 'PGRST202' ||
    errCode === '42883' ||
    errCode === 'PGRST204' ||
    errCode === '42703' ||
    errCode === '22P02';
  const shouldFallbackDirectInsert =
    isMissingRpcOrSchemaMismatch || (!rpcErr && !rpcRow?.id);

  if (!shouldFallbackDirectInsert) {
    return { row: null, error: rpcErr };
  }

  const directRow: Record<string, any> = {
    id: crypto.randomUUID(),
    title: params.title,
    description: params.description,
    subject_id: safeSubjectId,
    subject_name: params.subjectName,
    textbook_id: safeTextbookId,
    chapter_id: params.chapterId,
    chapter_name: params.chapterName,
    unit_id: params.unitId,
    lesson_id: params.lessonId,
    lecture_name: params.lectureName,
    topic: params.topic,
    source_type: params.sourceType,
    source_name: params.sourceName,
    original_filename: params.originalFileName,
    sanitized_filename: params.sanitizedFileName,
    page_number: params.pageNumber,
    page_range: params.pageRange,
    file_category: params.fileCategory,
    file_extension: params.fileExtension,
    mime_type: params.canonicalMime,
    size_bytes: params.sizeBytes,
    checksum_sha256: params.checksumSha256,
    integrity_verified: params.integrityVerified,
    storage_provider: params.storageProvider,
    storage_bucket:
      params.storageProvider === 'supabase' ? SUPABASE_STORAGE_BUCKET : params.r2Bucket,
    storage_key: cleanKey,
    r2_bucket: params.r2Bucket,
    r2_object_key: cleanKey,
    r2_etag: params.r2Etag,
    is_private: true,
    visibility: params.visibility,
    version: 1,
    uploaded_by_uid: params.actorUid,
    uploader_name: params.uploaderName,
    uploader_role: params.actorRole,
    uploaded_by_supabase_id: params.supabaseUserId,
  };

  let attemptRow = { ...directRow };
  let lastError: any = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('educational_files')
      .insert(attemptRow)
      .select('*')
      .single();

    if (!insertErr && inserted) {
      await writeEducationalFileAuditLog(supabaseAdmin, {
        file_id: inserted.id,
        file_version: 1,
        action: 'UPLOAD',
        actor_uid: params.actorUid,
        actor_role: params.actorRole,
        new_object_key: cleanKey,
        metadata: params.auditMetadata,
      }).catch(() => undefined);
      return { row: inserted as Record<string, any>, error: null };
    }

    lastError = insertErr;
    const iCode = String(insertErr?.code || '').toUpperCase();
    const iMsg = String(insertErr?.message || '');
    const colMatch =
      iMsg.match(/Could not find the '([^']+)' column/i) ||
      iMsg.match(/column "([^"]+)" of relation/i);
    if ((iCode === 'PGRST204' || iCode === '42703') && colMatch?.[1]) {
      const missingCol = colMatch[1];
      if (['textbook_id', 'storage_bucket', 'storage_key', 'storage_provider', 'uploaded_by_supabase_id', 'r2_etag'].includes(missingCol)) {
        delete attemptRow[missingCol];
        continue;
      }
    }
    break;
  }

  return { row: null, error: lastError || rpcErr };
}

function signPresignToken(payload: PresignUploadTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getPresignSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPresignToken(token: unknown): PresignUploadTokenPayload | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getPresignSigningSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PresignUploadTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (!isValidR2ObjectKey(parsed.objectKey)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function canMutateFile(user: PlatformAuthenticatedRequest['platformUser'], fileRow: any): boolean {
  if (!user || !fileRow) return false;
  if (isAdminRole(user.role)) return true;
  if (user.role === 'teacher') {
    return fileRow.uploaded_by_uid === user.uid;
  }
  return false;
}

const PUBLIC_FILE_COLUMN_LIST = [
  'id',
  'title',
  'description',
  'subject_id',
  'subject_name',
  'chapter_id',
  'chapter_name',
  'unit_id',
  'lesson_id',
  'lecture_name',
  'topic',
  'source_type',
  'source_name',
  'original_filename',
  'sanitized_filename',
  'page_number',
  'page_range',
  'file_category',
  'file_extension',
  'mime_type',
  'size_bytes',
  'checksum_sha256',
  'integrity_verified',
  'storage_provider',
  'is_private',
  'visibility',
  'version',
  'replaced_at',
  'uploaded_by_uid',
  'uploader_name',
  'uploader_role',
  'created_at',
  'updated_at',
] as const;

const PUBLIC_FILE_COLUMNS = PUBLIC_FILE_COLUMN_LIST.join(', ');

const INTERNAL_MUTATION_FETCH_COLUMNS =
  'id, title, subject_name, source_name, original_filename, visibility, uploaded_by_uid, r2_bucket, r2_object_key, version';

const INTERNAL_SIGNED_URL_FETCH_COLUMNS =
  'id, original_filename, sanitized_filename, file_category, file_extension, mime_type, storage_provider, r2_bucket, r2_object_key, is_private, integrity_verified, visibility, version, uploaded_by_uid';

export function isEducationalFilesEnabled(): boolean {
  return String(process.env.EDUCATIONAL_FILES_ENABLED || '').trim().toLowerCase() === 'true';
}

export function isStudentPreviewsEnabled(): boolean {
  return (
    String(process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED || '').trim().toLowerCase() ===
    'true'
  );
}

/**
 * Runtime allowlist sanitizer ensuring internal R2 coordinates and internal user IDs
 * (`r2_bucket`, `r2_object_key`, `r2_etag`, `uploaded_by_supabase_id`, `updated_by_uid`,
 * `preview_object_prefix`, `previous_object_key`) can never leak into any HTTP JSON response.
 */
export function sanitizePublicFileRow(
  row: Record<string, any>,
  permissions: { canEdit: boolean; canDelete: boolean }
): Record<string, any> {
  const safe: Record<string, any> = {};
  for (const col of PUBLIC_FILE_COLUMN_LIST) {
    if (Object.prototype.hasOwnProperty.call(row, col)) {
      safe[col] = row[col];
    }
  }
  safe.canEdit = permissions.canEdit;
  safe.canDelete = permissions.canDelete;
  return safe;
}

export function validateStoredFileForSignedUrl(
  fileRow: Record<string, any> | null | undefined,
  expectedBucket: string
): { ok: boolean; reason?: string } {
  if (!fileRow) {
    return { ok: false, reason: 'missing_row' };
  }
  const isSb = isSupabaseStoredFile(fileRow);
  if (fileRow.storage_provider !== 'cloudflare_r2' && !isSb) {
    return { ok: false, reason: 'invalid_storage_provider' };
  }
  if (fileRow.is_private !== true) {
    return { ok: false, reason: 'object_not_private' };
  }
  if (isSb) {
    if (
      fileRow.r2_bucket &&
      fileRow.r2_bucket !== SUPABASE_BUCKET_DB_MARKER &&
      fileRow.r2_bucket !== SUPABASE_STORAGE_BUCKET &&
      fileRow.r2_bucket !== expectedBucket
    ) {
      return { ok: false, reason: 'bucket_mismatch' };
    }
    const rawKey = String(fileRow.r2_object_key || fileRow.storage_key || '');
    if (!rawKey || (!rawKey.startsWith('sb://') && !isValidR2ObjectKey(rawKey))) {
      return { ok: false, reason: 'invalid_object_key' };
    }
  } else {
    if (!expectedBucket || fileRow.r2_bucket !== expectedBucket) {
      return { ok: false, reason: 'bucket_mismatch' };
    }
    if (!isValidR2ObjectKey(fileRow.r2_object_key)) {
      return { ok: false, reason: 'invalid_object_key' };
    }
  }
  if (
    !isCanonicalMimeForRecord({
      fileCategory: fileRow.file_category,
      fileExtension: fileRow.file_extension,
      mimeType: fileRow.mime_type,
    })
  ) {
    return { ok: false, reason: 'invalid_mime_type' };
  }
  if (fileRow.integrity_verified !== true) {
    return { ok: false, reason: 'integrity_not_verified' };
  }
  const versionNum = Number(fileRow.version);
  if (!Number.isInteger(versionNum) || versionNum < 1) {
    return { ok: false, reason: 'invalid_version' };
  }
  return { ok: true };
}

export interface EducationalFilesRouterDeps {
  authenticateMiddleware?: express.RequestHandler;
  getSupabaseAdmin?: typeof getSupabaseAdminClient;
  getR2Status?: () => {
    configured: boolean;
    bucketConfigured: boolean;
    endpointValid: boolean;
    signedUrlTtlSeconds: number;
    missingKeys: string[];
    missingEnvNames?: string[];
  };
  getR2Bucket?: typeof getR2BucketName;
  uploadToR2?: typeof uploadFileStreamToR2;
  deleteFromR2?: typeof deleteObjectFromR2;
  createSignedUrl?: typeof createPresignedR2DownloadUrl;
  isFeatureEnabled?: () => boolean;
  isPreviewsEnabled?: () => boolean;
}

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);
const MISSING_COLUMN_CODES = new Set(['42703', 'PGRST204']);
let lastMissingTableWarnAt = 0;

const RESERVED_AUDIT_METADATA_KEYS = new Set([
  'actor_uid',
  'actor_role',
  'actorUid',
  'actorRole',
  'action',
  'file_id',
  'fileId',
  'file_version',
  'fileVersion',
  'version',
  'previousVersion',
  'previous_object_key',
  'previousObjectKey',
  'new_object_key',
  'newObjectKey',
  'r2_object_key',
  'r2ObjectKey',
  'r2_bucket',
  'r2Bucket',
  'r2_etag',
  'r2Etag',
  'sha256',
  'sizeBytes',
  'originalFileName',
  'title',
  'updatedFields',
]);
const MAX_AUDIT_METADATA_BYTES = 16384;

export function buildSafeAuditMetadata(
  raw?: Record<string, unknown>
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (RESERVED_AUDIT_METADATA_KEYS.has(key)) continue;
    if (value === undefined) continue;
    safe[key] = typeof value === 'string' ? cleanText(value, 200) : value;
  }
  const serializedBytes = Buffer.byteLength(JSON.stringify(safe), 'utf8');
  if (serializedBytes > MAX_AUDIT_METADATA_BYTES) {
    throw new Error('AUDIT_METADATA_TOO_LARGE');
  }
  return safe;
}

function sanitizeErrorSummary(err: any): {
  name: string | null;
  code: string | null;
  message: string;
  details: string | null;
  hint: string | null;
} {
  const secretValues = [
    process.env.R2_SECRET_ACCESS_KEY,
    process.env.R2_ACCESS_KEY_ID,
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 6);

  const scrub = (val: unknown, max = 240): string => {
    let out = String(val ?? '')
      .replace(CONTROL_CHARS_RE, ' ')
      .replace(/\s+/g, ' ')
      .replace(/(bearer\s+|sb_secret_|eyJ)[A-Za-z0-9._-]+/gi, '[REDACTED]')
      .replace(/X-Amz-Signature=[A-Za-z0-9]+/gi, 'X-Amz-Signature=[REDACTED]')
      .replace(/X-Amz-Credential=[^&\s]+/gi, 'X-Amz-Credential=[REDACTED]');
    for (const secret of secretValues) {
      if (out.includes(secret)) {
        out = out.split(secret).join('[REDACTED]');
      }
    }
    return out.trim().slice(0, max);
  };

  return {
    name: err?.name ? scrub(err.name, 80) : null,
    code: err?.code ? scrub(err.code, 40) : null,
    message: scrub(err?.message || 'Unknown error', 240),
    details: err?.details ? scrub(err.details, 180) : null,
    hint: err?.hint ? scrub(err.hint, 180) : null,
  };
}

function isMissingEducationalFilesTableError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  if (MISSING_COLUMN_CODES.has(code)) return false;
  if (MISSING_TABLE_CODES.has(code)) return true;
  const msg = `${String(err?.message || '')} ${String(err?.details || '')}`.toLowerCase();
  return (
    msg.includes('educational_files') &&
    ((msg.includes('relation ') && msg.includes('does not exist')) ||
      msg.includes('could not find the table') ||
      (msg.includes('table ') && msg.includes('schema cache')))
  );
}

function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  return MISSING_COLUMN_CODES.has(code);
}

function sanitizePostgrestSearch(raw: unknown): string {
  return cleanText(raw, 100)
    .replace(/[,()*%\\.:'"`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyDbMutationError(
  err: any,
  action: 'insert' | 'replace' | 'update' | 'delete'
): {
  status: number;
  code: string;
  error: string;
  summary: ReturnType<typeof sanitizeErrorSummary>;
} {
  const summary = sanitizeErrorSummary(err);
  const pgCode = String(summary.code || '').toUpperCase();
  const msgLower = `${summary.message} ${summary.details || ''}`.toLowerCase();
  const msgUpper = `${summary.message} ${summary.details || ''}`.toUpperCase();

  if (pgCode === 'PGRST202' || pgCode === '42883') {
    return {
      status: 503,
      code: 'SCHEMA_MISSING',
      error: 'دالة قاعدة البيانات المطلوبة غير متوفرة في Supabase بعد. يرجى استكمال ترحيل المخطط المعتمد.',
      summary,
    };
  }

  if (isMissingEducationalFilesTableError(err)) {
    return {
      status: 503,
      code: 'SCHEMA_MISSING',
      error:
        'جدول educational_files غير منشأ في Supabase بعد. يرجى استكمال ترحيل المخطط المعتمد.',
      summary,
    };
  }

  if (isMissingColumnError(err)) {
    return {
      status: 503,
      code: 'SCHEMA_OUTDATED',
      error:
        'بنية جدول educational_files غير محدثة في Supabase (عمود مفقود). يرجى استكمال ترحيل المخطط المعتمد.',
      summary,
    };
  }

  if (pgCode === 'P0002' || msgUpper.includes('EDU_FILE_NOT_FOUND')) {
    return {
      status: 404,
      code: 'FILE_NOT_FOUND',
      error: 'الملف غير موجود.',
      summary,
    };
  }

  if (pgCode === '40001' || msgUpper.includes('EDU_FILE_VERSION_CONFLICT')) {
    return {
      status: 409,
      code: 'VERSION_CONFLICT',
      error: 'تم تعديل أو استبدال هذا الملف من جلسة أخرى. يرجى تحديث القائمة والمحاولة مجدداً.',
      summary,
    };
  }

  if (
    msgUpper.includes('EDU_FILE_FORBIDDEN') ||
    msgUpper.includes('EDU_FILE_FORBIDDEN_ACTOR_ROLE')
  ) {
    return {
      status: 403,
      code: 'FORBIDDEN',
      error: 'غير مصرح لك بتنفيذ هذه العملية على هذا الملف.',
      summary,
    };
  }

  const extractSafeConstraintHint = (): string => {
    const rawCombined = `${summary.message || ''} ${summary.details || ''}`;
    const constraintMatch = rawCombined.match(/constraint\s+"([a-zA-Z0-9_]+)"/i);
    if (constraintMatch?.[1]) return ` (${pgCode}: ${constraintMatch[1]})`;
    const keyMatch = rawCombined.match(/Key\s+\(([a-zA-Z0-9_,\s]+)\)=/i);
    if (keyMatch?.[1]) return ` (${pgCode}: ${keyMatch[1].trim()})`;
    const colMatch = rawCombined.match(/column\s+"([a-zA-Z0-9_]+)"/i);
    if (colMatch?.[1]) return ` (${pgCode}: ${colMatch[1]})`;
    return pgCode ? ` (${pgCode})` : '';
  };

  if (pgCode === '23505') {
    return {
      status: 409,
      code: 'DUPLICATE_FILE',
      error: `يوجد سجل مطابق لهذا الملف مسبقاً في قاعدة البيانات${extractSafeConstraintHint()}.`,
      summary,
    };
  }

  if (pgCode === '23503') {
    return {
      status: 400,
      code: 'REFERENCE_ERROR',
      error: `تعذر ربط بيانات الملف بمرجع غير موجود في قاعدة البيانات${extractSafeConstraintHint()}.`,
      summary,
    };
  }

  if (
    msgLower.includes('educational_file_audit_logs') ||
    msgUpper.includes('EDU_FILE_AUDIT_IMMUTABLE')
  ) {
    return {
      status: 500,
      code: 'AUDIT_LOG_FAILED',
      error: 'تعذر تسجيل عملية التدقيق، وتم التراجع عن التغيير.',
      summary,
    };
  }

  if (
    pgCode === '22023' ||
    pgCode === '23502' ||
    pgCode === '23514' ||
    pgCode === '22P02' ||
    msgUpper.includes('EDU_FILE_INVALID_') ||
    msgUpper.includes('EDU_FILE_EMPTY_PATCH') ||
    msgUpper.includes('EDU_FILE_FORBIDDEN_PATCH_FIELD') ||
    msgUpper.includes('EDU_FILE_REPLACE_REQUIRES_NEW_OBJECT_KEY') ||
    msgUpper.includes('EDU_FILE_AUDIT_METADATA_TOO_LARGE') ||
    msgUpper.includes('EDU_FILE_STALE_PREVIEW_REJECTED')
  ) {
    const hint = extractSafeConstraintHint();
    return {
      status: 400,
      code: 'INVALID_RECORD',
      error:
        (action === 'replace'
          ? 'بيانات تحديث الملف غير مطابقة لقيود قاعدة البيانات'
          : action === 'update'
            ? 'بيانات تعديل الملف غير مطابقة لقيود قاعدة البيانات'
            : action === 'delete'
              ? 'تعذر تنفيذ طلب الحذف بسبب معاملات غير صالحة'
              : 'بيانات الملف المرفوع غير مطابقة لقيود قاعدة البيانات') + `${hint}.`,
      summary,
    };
  }

  if (pgCode === '42501') {
    return {
      status: 503,
      code: 'DB_PERMISSION_DENIED',
      error: 'رفضت قاعدة البيانات العملية بسبب صلاحيات RLS أو مفتاح الخادم (تحقق من SUPABASE_SECRET_KEY).',
      summary,
    };
  }

  const isTransient =
    msgLower.includes('fetch failed') ||
    msgLower.includes('timeout') ||
    msgLower.includes('econnreset') ||
    msgLower.includes('network');

  return {
    status: isTransient ? 503 : 500,
    code: isTransient ? 'DB_UNAVAILABLE' : 'DB_WRITE_FAILED',
    error: isTransient
      ? 'تعذر الاتصال بقاعدة بيانات Supabase حالياً، يرجى المحاولة بعد قليل.'
      : action === 'replace'
        ? 'تعذر تحديث سجل الملف في Supabase.'
        : action === 'update'
          ? 'تعذر تعديل بيانات الملف في Supabase.'
          : action === 'delete'
            ? 'تعذر حذف سجل الملف من قاعدة البيانات.'
            : 'تعذر حفظ بيانات الملف في قاعدة بيانات Supabase.',
    summary,
  };
}

async function writeEducationalFileAuditLog(
  supabaseAdmin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  entry: {
    file_id: string | null;
    file_version?: number | null;
    action: 'UPLOAD' | 'REPLACE' | 'UPDATE_METADATA' | 'DELETE' | 'SIGNED_URL_ISSUED';
    actor_uid: string;
    actor_role: string;
    previous_object_key?: string | null;
    new_object_key?: string | null;
    metadata: Record<string, unknown>;
  }
): Promise<{ ok: boolean; summary?: ReturnType<typeof sanitizeErrorSummary> }> {
  try {
    const safeMetadata = buildSafeAuditMetadata(entry.metadata);
    const result = await supabaseAdmin.from('educational_file_audit_logs').insert({
      ...entry,
      metadata: safeMetadata,
    });
    if (result?.error) {
      return { ok: false, summary: sanitizeErrorSummary(result.error) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, summary: sanitizeErrorSummary(err) };
  }
}

export function createEducationalFilesRouter(deps: EducationalFilesRouterDeps = {}): Router {
  const router = Router();
  const authMw = deps.authenticateMiddleware || authenticatePlatformUser;
  const resolveSupabase = deps.getSupabaseAdmin || getSupabaseAdminClient;
  const resolveR2Status = deps.getR2Status || getR2ConfigurationStatus;
  const resolveR2Bucket = deps.getR2Bucket || getR2BucketName;
  const runUploadToR2 = deps.uploadToR2 || uploadFileStreamToR2;
  const runDeleteFromR2 = deps.deleteFromR2 || deleteObjectFromR2;
  const runCreateSignedUrl = deps.createSignedUrl || createPresignedR2DownloadUrl;
  const checkEnabled = deps.isFeatureEnabled || isEducationalFilesEnabled;
  const checkPreviewsEnabled = deps.isPreviewsEnabled || isStudentPreviewsEnabled;

  const requireFeatureEnabled: express.RequestHandler = (_req, res, next) => {
    if (!checkEnabled()) {
      return res.status(503).json({
        code: 'FEATURE_DISABLED',
        error: 'ميزة الملفات التعليمية معطلة حالياً على الخادم.',
      });
    }
    return next();
  };

  router.use(authMw);

  /**
   * GET /api/educational-files/status
   * Strictly staff/admin-only readiness summary without exposing infrastructure details or missing key names.
   */
  router.get(
    '/status',
    requirePlatformRoles(['teacher', 'admin']),
    (_req: PlatformAuthenticatedRequest, res: Response) => {
      const r2Status = resolveR2Status();
      const missingR2Env = Array.isArray(r2Status.missingEnvNames)
        ? r2Status.missingEnvNames
        : Array.isArray(r2Status.missingKeys)
          ? r2Status.missingKeys
          : [];
      const supabaseStorageReady = Boolean(resolveSupabase());
      const preferredMode = getPreferredStorageMode();
      const activeStorageProvider: 'cloudflare_r2' | 'supabase' | 'none' =
        preferredMode === 'supabase' && supabaseStorageReady
          ? 'supabase'
          : r2Status.configured
            ? 'cloudflare_r2'
            : supabaseStorageReady
              ? 'supabase'
              : 'none';
      const driverStatus = getStorageDriverStatus(resolveSupabase());
      return res.json({
        enabled: checkEnabled(),
        studentPreviewsEnabled: checkPreviewsEnabled(),
        r2Configured: Boolean(r2Status.configured),
        r2EndpointValid: driverStatus.r2EndpointValid,
        supabaseStorageReady,
        supabaseBucket: driverStatus.supabaseBucket,
        activeStorageProvider,
        preferredStorageMode: preferredMode,
        fallbackActive: driverStatus.fallbackActive,
        missingR2Env,
        allowedExtensions: ALLOWED_EXTENSIONS_LIST,
        limits: {
          pdfMaxBytes: EDUCATIONAL_FILE_RULES['.pdf'].maxBytes,
          docxMaxBytes: EDUCATIONAL_FILE_RULES['.docx'].maxBytes,
          imageMaxBytes: EDUCATIONAL_FILE_RULES['.png'].maxBytes,
        },
      });
    }
  );

  router.use(requireFeatureEnabled);

  /**
   * GET /api/educational-files
   * Lists educational files with classification filters (Subject, Chapter, Lecture, Topic, Category).
   * Students strictly see ONLY published files.
   */
  router.get(
    '/',
    requirePlatformRoles(['student', 'teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

    const user = req.platformUser!;
    const subject = cleanText(req.query.subject, 120);
    const chapterId = cleanText(req.query.chapterId, 120);
    const chapterName = cleanText(req.query.chapterName, 120);
    const lecture = cleanText(req.query.lecture, 120);
    const topic = cleanText(req.query.topic, 120).replace(/[%_\\]/g, '').trim();
    const category = cleanText(req.query.category, 20);
    const sourceType = cleanText(req.query.sourceType, 40);
    const requestedVisibility = cleanText(req.query.visibility, 20);
    const search = sanitizePostgrestSearch(req.query.search);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 60) || 60));
    const offset = Math.max(0, Number(req.query.offset || 0) || 0);

    try {
      let query = supabaseAdmin
        .from('educational_files')
        .select(PUBLIC_FILE_COLUMNS, { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (user.role === 'student') {
        query = query.eq('visibility', 'published');
      } else if (requestedVisibility && VALID_VISIBILITIES.has(requestedVisibility)) {
        query = query.eq('visibility', requestedVisibility);
      }

      if (subject && subject !== 'all') {
        query = query.eq('subject_name', subject);
      }
      if (chapterId && chapterId !== 'all') {
        query = query.eq('chapter_id', chapterId);
      }
      if (chapterName && chapterName !== 'all') {
        query = query.eq('chapter_name', chapterName);
      }
      if (lecture && lecture !== 'all') {
        query = query.eq('lecture_name', lecture);
      }
      if (topic && topic !== 'all') {
        query = query.ilike('topic', `%${topic}%`);
      }
      if (category && ['pdf', 'docx', 'image'].includes(category)) {
        query = query.eq('file_category', category);
      }
      if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
        query = query.eq('source_type', sourceType);
      }
      if (search) {
        query = query.or(
          `title.ilike.%${search}%,original_filename.ilike.%${search}%,source_name.ilike.%${search}%,topic.ilike.%${search}%,lecture_name.ilike.%${search}%`
        );
      }

      const { data, count, error } = await query;
      if (error) {
        const summary = sanitizeErrorSummary(error);

        if (isMissingEducationalFilesTableError(error)) {
          if (Date.now() - lastMissingTableWarnAt > 60_000) {
            lastMissingTableWarnAt = Date.now();
            console.warn(
              '[EducationalFiles GET] Table educational_files missing.',
              JSON.stringify(summary)
            );
          }
          return res.status(503).json({
            code: 'SCHEMA_MISSING',
            schemaReady: false,
            error:
              user.role === 'student'
                ? 'مكتبة الملفات التعليمية غير متاحة حالياً، يرجى المحاولة لاحقاً.'
                : 'جدول educational_files غير منشأ في Supabase بعد. يرجى استكمال ترحيل المخطط المعتمد.',
          });
        }

        if (isMissingColumnError(error)) {
          console.warn('[EducationalFiles GET] Schema mismatch:', JSON.stringify(summary));
          return res.status(503).json({
            code: 'SCHEMA_OUTDATED',
            error:
              user.role === 'student'
                ? 'مكتبة الملفات التعليمية قيد التحديث حالياً، يرجى المحاولة لاحقاً.'
                : 'بنية جدول educational_files غير محدثة في Supabase. يرجى استكمال ترحيل المخطط المعتمد.',
          });
        }

        if (summary.code === 'PGRST100') {
          console.warn('[EducationalFiles GET] Invalid query filter:', JSON.stringify(summary));
          return res.status(400).json({ error: 'معاملات البحث أو التصفية غير صالحة.' });
        }

        const msgLower = summary.message.toLowerCase();
        const isTransientUpstream =
          msgLower.includes('fetch failed') ||
          msgLower.includes('timeout') ||
          msgLower.includes('econnreset') ||
          msgLower.includes('network');

        console.error('[EducationalFiles GET] Supabase error:', JSON.stringify(summary));
        return res.status(isTransientUpstream ? 503 : 500).json({
          error: isTransientUpstream
            ? 'تعذر الاتصال بقاعدة بيانات الملفات التعليمية حالياً، يرجى المحاولة بعد قليل.'
            : 'تعذر جلب قائمة الملفات التعليمية من قاعدة البيانات.',
        });
      }

      const files = (data || []).map((row: any) =>
        sanitizePublicFileRow(row, {
          canEdit: canMutateFile(user, row),
          canDelete: canMutateFile(user, row),
        })
      );

      return res.json({
        files,
        total: count ?? files.length,
        limit,
        offset,
        schemaReady: true,
      });
    } catch (err) {
      console.error('[EducationalFiles GET] error:', JSON.stringify(sanitizeErrorSummary(err)));
      return res.status(500).json({ error: 'حدث خطأ أثناء تحميل الملفات التعليمية.' });
    }
  }
);

/**
 * POST /api/educational-files/uploads/init
 * Initializes a validated chunked upload targeting Cloudflare R2 + Supabase.
 * Supports creating a new file OR replacing an existing file (`replaceFileId`).
 */
  /**
   * POST /api/educational-files/upload-direct
   * Zero-CORS direct server upload into private Supabase Storage bucket.
   * Accepts JSON { fileName, mimeType, totalBytes, contentBase64, ...metadata }.
   */
  router.post(
    '/upload-direct',
    express.json({ limit: process.env.VERCEL ? '4mb' : '25mb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({
          code: 'SUPABASE_NOT_CONFIGURED',
          error: 'خدمة التخزين السحابي (Supabase) غير مهيأة على الخادم.',
          detail: 'Supabase admin client is not configured (check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY).',
        });
      }

      const user = req.platformUser!;
      const actorRole = resolveVerifiedActorRole(user);
      if (!actorRole) {
        return res.status(403).json({
          code: 'UPLOAD_FORBIDDEN',
          error: 'غير مصرح لك برفع الملفات.',
          detail: `Role "${user.role}" is not permitted to upload educational files.`,
        });
      }

      const body = req.body || {};
      const rawBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
      const cleanedBase64 = rawBase64.includes(',')
        ? rawBase64.slice(rawBase64.indexOf(',') + 1).replace(/\s+/g, '')
        : rawBase64.replace(/\s+/g, '');

      if (!cleanedBase64) {
        return res.status(400).json({ error: 'بيانات الملف المرفوع فارغة.' });
      }

      const fileBuffer = Buffer.from(cleanedBase64, 'base64');
      if (fileBuffer.length <= 0) {
        return res.status(400).json({ error: 'تعذر فك ترميز الملف المرفوع.' });
      }
      if (fileBuffer.length > 4 * 1024 * 1024) {
        return res.status(413).json({
          code: 'USE_PRESIGNED_UPLOAD',
          error:
            'الرفع المباشر عبر الخادم مخصص للملفات الأصغر من 4 ميجابايت فقط. يرجى استخدام الرفع المباشر الموقّع إلى Supabase Storage.',
        });
      }

      const validation = validateDeclaredFile({
        fileName: String(body.fileName || ''),
        mimeType: String(body.mimeType || ''),
        totalBytes: fileBuffer.length,
      });
      if ('error' in validation) {
        return res.status(validation.status).json({ error: validation.error });
      }

      if (!verifyMagicHeader(validation.rule.extension, fileBuffer)) {
        return res.status(400).json({
          error: `تعذر التحقق من سلامة ترويسة الملف "${validation.originalFileName}" لصيغة ${validation.rule.extension.toUpperCase()}.`,
        });
      }

      let replaceFileId: string | null = null;
      let replaceExpectedVersion: number | null = null;
      let existingRow: Record<string, any> | null = null;
      if (body.replaceFileId) {
        try {
          replaceFileId = assertValidUuid(body.replaceFileId);
        } catch {
          return res.status(400).json({ error: 'معرف الملف المستهدف للاستبدال غير صالح.' });
        }
        const parsedExpected = parseOptionalExpectedVersion(body.expectedVersion);
        if (!parsedExpected.ok) {
          return res.status(400).json({ code: 'INVALID_EXPECTED_VERSION', error: parsedExpected.error });
        }
        replaceExpectedVersion = parsedExpected.value ?? null;

        const { data: foundRow, error: fetchErr } = await supabaseAdmin
          .from('educational_files')
          .select(INTERNAL_MUTATION_FETCH_COLUMNS)
          .eq('id', replaceFileId)
          .maybeSingle();
        if (fetchErr || !foundRow) {
          return res.status(fetchErr ? 500 : 404).json({
            error: fetchErr ? 'تعذر التحقق من الملف المستهدف للاستبدال.' : 'الملف المطلوب استبداله غير موجود.',
          });
        }
        if (!canMutateFile(user, foundRow)) {
          return res.status(403).json({ error: 'غير مصرح لك باستبدال هذا الملف.' });
        }
        existingRow = foundRow as Record<string, any>;
      }

      const subjectName = cleanText(body.subjectName, 120) || 'الرياضيات (السادس العلمي)';
      const topic = cleanText(body.topic, 160) || 'عام';
      const sourceName = cleanText(body.sourceName, 160) || 'المصدر الرسمي';
      const rawSourceType = cleanText(body.sourceType, 40) || 'textbook';
      const sourceType = VALID_SOURCE_TYPES.has(rawSourceType) ? rawSourceType : 'other';
      const rawVisibility = cleanText(body.visibility, 20) || 'published';
      const visibility = VALID_VISIBILITIES.has(rawVisibility)
        ? (rawVisibility as 'private' | 'published' | 'archived')
        : 'published';
      const title =
        cleanText(body.title, 200) ||
        cleanText(validation.originalFileName.replace(/\.[^.]+$/, ''), 200) ||
        'ملف تعليمي';

      const objectKey = buildSupabaseObjectKey({
        category: validation.rule.category,
        subjectName,
        sanitizedFileName: validation.sanitizedFileName,
      });
      const checksumSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      try {
        const uploaded = await uploadBufferToSupabaseStorage(supabaseAdmin, {
          objectKey,
          buffer: fileBuffer,
          mimeType: validation.rule.canonicalMime,
        });

        const safeAuditMetadata = buildSafeAuditMetadata({
          uploadId: crypto.randomUUID(),
          uploadMode: 'direct_supabase_storage',
        });

        if (replaceFileId && existingRow) {
          const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
            'edu_file_replace_with_audit',
            {
              p_file_id: replaceFileId,
              p_expected_version: replaceExpectedVersion ?? Number(existingRow.version || 1),
              p_title: title,
              p_description: cleanNullableText(body.description, 1000),
              p_subject_id: cleanNullableText(body.subjectId, 120),
              p_subject_name: subjectName,
              p_chapter_id: cleanNullableText(body.chapterId, 120),
              p_chapter_name: cleanNullableText(body.chapterName, 160),
              p_unit_id: cleanNullableText(body.unitId, 120),
              p_lesson_id: cleanNullableText(body.lessonId, 120),
              p_lecture_name: cleanNullableText(body.lectureName, 160),
              p_topic: topic,
              p_source_type: sourceType,
              p_source_name: sourceName,
              p_original_filename: validation.originalFileName,
              p_sanitized_filename: validation.sanitizedFileName,
              p_page_number: parsePageNumber(body.pageNumber),
              p_page_range: cleanNullableText(body.pageRange, 60),
              p_file_category: validation.rule.category,
              p_file_extension: validation.rule.extension,
              p_mime_type: validation.rule.canonicalMime,
              p_size_bytes: fileBuffer.length,
              p_checksum_sha256: checksumSha256,
              p_integrity_verified: true,
              p_r2_bucket: uploaded.bucket,
              p_r2_object_key: uploaded.objectKey,
              p_r2_etag: uploaded.etag,
              p_visibility: visibility,
              p_actor_uid: user.uid,
              p_actor_role: actorRole,
              p_audit_metadata: safeAuditMetadata,
            }
          );

          const rpcPayload = rpcData as Record<string, any> | null;
          const updatedRow =
            rpcPayload && typeof rpcPayload.file === 'object' && rpcPayload.file !== null
              ? (rpcPayload.file as Record<string, any>)
              : null;

          if (rpcErr || !updatedRow) {
            await deleteObjectFromSupabaseStorage(supabaseAdmin, uploaded.objectKey).catch(() => {});
            const classified = classifyDbMutationError(
              rpcErr || new Error('Invalid RPC response payload'),
              'replace'
            );
            return res.status(classified.status).json({ code: classified.code, error: classified.error });
          }

          const prevKey =
            typeof rpcPayload?.previous_object_key === 'string'
              ? rpcPayload.previous_object_key
              : existingRow.r2_object_key;
          if (prevKey && prevKey !== uploaded.objectKey) {
            if (isSupabaseStoredFile({ r2_bucket: existingRow.r2_bucket, r2_object_key: prevKey })) {
              await deleteObjectFromSupabaseStorage(supabaseAdmin, prevKey).catch(() => {});
            } else if (isValidR2ObjectKey(prevKey)) {
              await runDeleteFromR2(prevKey).catch(() => {});
            }
          }

          return res.status(200).json({
            file: sanitizePublicFileRow(updatedRow, { canEdit: true, canDelete: true }),
            replaced: true,
            storageProvider: 'supabase',
          });
        }

        const safeSupabaseUserId =
          user.supabaseUserId && SAFE_UUID_RE.test(user.supabaseUserId) ? user.supabaseUserId : null;

        const { row: insertedRow, error: insertErr } = await insertEducationalFileRecordWithFallback(
          supabaseAdmin,
          {
            title,
            description: cleanNullableText(body.description, 1000),
            subjectId: cleanOptionalUuid(body.subjectId),
            subjectName,
            textbookId: cleanOptionalUuid(body.textbookId),
            chapterId: cleanNullableText(body.chapterId, 120),
            chapterName: cleanNullableText(body.chapterName, 160),
            unitId: cleanNullableText(body.unitId, 120),
            lessonId: cleanNullableText(body.lessonId, 120),
            lectureName: cleanNullableText(body.lectureName, 160),
            topic,
            sourceType,
            sourceName,
            originalFileName: validation.originalFileName,
            sanitizedFileName: validation.sanitizedFileName,
            pageNumber: parsePageNumber(body.pageNumber),
            pageRange: cleanNullableText(body.pageRange, 60),
            fileCategory: validation.rule.category,
            fileExtension: validation.rule.extension,
            canonicalMime: validation.rule.canonicalMime,
            sizeBytes: fileBuffer.length,
            checksumSha256,
            integrityVerified: true,
            storageProvider: 'supabase',
            r2Bucket: SUPABASE_BUCKET_DB_MARKER,
            rawObjectKey: resolveSupabaseObjectPath(uploaded.objectKey),
            r2Etag: uploaded.etag,
            visibility,
            actorUid: user.uid,
            actorRole,
            uploaderName: cleanNullableText(user.displayName, 160),
            supabaseUserId: safeSupabaseUserId,
            auditMetadata: safeAuditMetadata,
          }
        );

        if (insertErr || !insertedRow || !insertedRow.id) {
          await deleteObjectFromSupabaseStorage(supabaseAdmin, uploaded.objectKey).catch(() => {});
          const classified = classifyDbMutationError(
            insertErr || new Error('Invalid insert response payload'),
            'insert'
          );
          return res.status(classified.status).json({ code: classified.code, error: classified.error });
        }

        return res.status(201).json({
          file: sanitizePublicFileRow(insertedRow, { canEdit: true, canDelete: true }),
          replaced: false,
          storageProvider: 'supabase',
        });
      } catch (err) {
        const summary = sanitizeErrorSummary(err);
        console.error('[EducationalFiles DirectUpload] error:', JSON.stringify(summary));
        return res.status(502).json({
          code: 'SUPABASE_UPLOAD_ERROR',
          error: `تعذر رفع الملف إلى Supabase Storage: ${summary.message}`,
          detail: summary.message,
          debugCode: summary.code || summary.name || 'SUPABASE_UPLOAD_ERROR',
        });
      }
    }
  );

  /**
   * POST /api/educational-files/presign-upload
   * Stateless direct browser upload initializer with automatic R2 -> Supabase Storage fallback.
   */
  router.post(
    '/presign-upload',
    express.json({ limit: '128kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      const r2 = resolveR2Status();
      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({
          code: 'SUPABASE_NOT_CONFIGURED',
          error: 'خدمة Supabase غير مهيأة على الخادم.',
          detail: 'Supabase admin client is not configured (check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY).',
        });
      }

      const preferredMode = getPreferredStorageMode();
      const body = req.body || {};

      if (!r2.configured && preferredMode === 'r2') {
        const missingR2Env = Array.isArray(r2.missingEnvNames)
          ? r2.missingEnvNames
          : r2.missingKeys;
        return res.status(503).json({
          error: 'إعدادات Cloudflare R2 غير مكتملة على الخادم. تأكد من صحة R2_ACCOUNT_ID و R2_ENDPOINT.',
          code: 'R2_NOT_CONFIGURED',
          detail: `Missing R2 env: ${missingR2Env.join(', ')}`,
          missingR2Env,
        });
      }

      const user = req.platformUser!;
      const actorRole = resolveVerifiedActorRole(user);
      if (!actorRole) {
        return res.status(403).json({
          code: 'UPLOAD_FORBIDDEN',
          error: 'غير مصرح لك برفع الملفات.',
          detail: `Role "${user.role}" is not permitted to upload educational files.`,
        });
      }

      const validation = validateDeclaredFile({
        fileName: String(body.fileName || ''),
        mimeType: String(body.mimeType || ''),
        totalBytes: Number(body.totalBytes),
      });
      if ('error' in validation) {
        return res.status(validation.status).json({ error: validation.error });
      }

      let replaceFileId: string | null = null;
      let replaceExpectedVersion: number | null = null;
      if (body.replaceFileId) {
        try {
          replaceFileId = assertValidUuid(body.replaceFileId);
        } catch {
          return res.status(400).json({ error: 'معرف الملف المستهدف للاستبدال غير صالح.' });
        }
        const parsedExpected = parseOptionalExpectedVersion(body.expectedVersion);
        if (!parsedExpected.ok) {
          return res.status(400).json({
            code: 'INVALID_EXPECTED_VERSION',
            error: parsedExpected.error,
          });
        }
        replaceExpectedVersion = parsedExpected.value ?? null;

        const { data: existingRow, error: fetchErr } = await supabaseAdmin
          .from('educational_files')
          .select('id, uploaded_by_uid, r2_object_key, version')
          .eq('id', replaceFileId)
          .maybeSingle();

        if (fetchErr) {
          return res.status(500).json({ error: 'تعذر التحقق من الملف المستهدف للاستبدال.' });
        }
        if (!existingRow) {
          return res.status(404).json({ error: 'الملف المطلوب استبداله غير موجود.' });
        }
        if (!canMutateFile(user, existingRow)) {
          return res.status(403).json({ error: 'غير مصرح لك باستبدال هذا الملف (يتطلب صلاحية المالك أو الإدارة).' });
        }
        if (replaceExpectedVersion !== null && Number(existingRow.version) !== replaceExpectedVersion) {
          return res.status(409).json({
            code: 'VERSION_CONFLICT',
            error: 'تم تعديل أو استبدال هذا الملف من جلسة أخرى. يرجى تحديث القائمة والمحاولة مجدداً.',
          });
        }
      }

      const subjectName = cleanText(body.subjectName, 120) || 'الرياضيات (السادس العلمي)';
      const topic = cleanText(body.topic, 160) || 'عام';
      const sourceName = cleanText(body.sourceName, 160) || 'المصدر الرسمي';
      const rawSourceType = cleanText(body.sourceType, 40) || 'textbook';
      const sourceType = VALID_SOURCE_TYPES.has(rawSourceType) ? rawSourceType : 'other';
      const rawVisibility = cleanText(body.visibility, 20) || 'published';
      const visibility = VALID_VISIBILITIES.has(rawVisibility)
        ? (rawVisibility as 'private' | 'published' | 'archived')
        : 'published';
      const title =
        cleanText(body.title, 200) ||
        cleanText(validation.originalFileName.replace(/\.[^.]+$/, ''), 200) ||
        'ملف تعليمي';

      const uploadId = crypto.randomUUID();
      const declaredBytes = Math.floor(Number(body.totalBytes));
      const baseTokenFields = {
        uploadId,
        ownerUid: user.uid,
        ownerRole: actorRole,
        supabaseUserId: user.supabaseUserId,
        originalFileName: validation.originalFileName,
        sanitizedFileName: validation.sanitizedFileName,
        fileExtension: validation.rule.extension,
        fileCategory: validation.rule.category,
        canonicalMime: validation.rule.canonicalMime,
        declaredBytes,
        title,
        description: cleanNullableText(body.description, 1000),
        subjectId: cleanOptionalUuid(body.subjectId),
        subjectName,
        textbookId: cleanOptionalUuid(body.textbookId),
        chapterId: cleanNullableText(body.chapterId, 120),
        chapterName: cleanNullableText(body.chapterName, 160),
        unitId: cleanNullableText(body.unitId, 120),
        lessonId: cleanNullableText(body.lessonId, 120),
        lectureName: cleanNullableText(body.lectureName, 160),
        topic,
        sourceType,
        sourceName,
        pageNumber: parsePageNumber(body.pageNumber),
        pageRange: cleanNullableText(body.pageRange, 60),
        visibility,
        replaceFileId,
        replaceExpectedVersion,
      };

      const issueSupabasePresign = async (fallbackReason?: string) => {
        const sbObjectKey = buildSupabaseObjectKey({
          category: validation.rule.category,
          subjectName,
          sanitizedFileName: validation.sanitizedFileName,
        });
        const sbPresigned = await createSignedSupabaseUploadUrl(supabaseAdmin, {
          objectKey: sbObjectKey,
          mimeType: validation.rule.canonicalMime,
        });
        const cleanObjectKey = resolveSupabaseObjectPath(sbPresigned.objectKey);
        const uploadToken = signPresignToken({
          ...baseTokenFields,
          objectKey: cleanObjectKey,
          bucket: SUPABASE_BUCKET_DB_MARKER,
          storageProvider: 'supabase',
          exp: Date.now() + sbPresigned.expiresInSeconds * 1000,
        });
        return res.json({
          uploadId,
          uploadToken,
          uploadUrl: sbPresigned.signedUrl,
          token: sbPresigned.token,
          path: cleanObjectKey,
          objectKey: cleanObjectKey,
          bucket: SUPABASE_STORAGE_BUCKET,
          storageProvider: 'supabase',
          fallbackUsed: Boolean(fallbackReason),
          ...(fallbackReason ? { fallbackReason } : {}),
          expiresInSeconds: sbPresigned.expiresInSeconds,
          expiresAt: sbPresigned.expiresAt,
          requiredHeaders: {
            'Content-Type': validation.rule.canonicalMime,
            'x-upsert': 'true',
          },
          category: validation.rule.category,
          maxBytesForType: validation.rule.maxBytes,
          originalFileName: validation.originalFileName,
        });
      };

      const clientRequestedSupabase = body.storageProvider === 'supabase';
      if (clientRequestedSupabase || preferredMode === 'supabase' || !r2.configured) {
        try {
          return await issueSupabasePresign(
            !r2.configured && preferredMode === 'auto' ? 'r2_unconfigured' : undefined
          );
        } catch (sbErr) {
          const summary = sanitizeErrorSummary(sbErr);
          console.error('[EducationalFiles Supabase Presign] error:', JSON.stringify(summary));
          return res.status(502).json({
            code: 'SUPABASE_PRESIGN_ERROR',
            error: `تعذر إنشاء رابط الرفع في Supabase Storage: ${summary.message}`,
            debugCode: summary.code || summary.name || 'SUPABASE_PRESIGN_ERROR',
            detail: summary.message,
          });
        }
      }

      const objectKey = buildR2ObjectKey({
        category: validation.rule.category,
        subjectName,
        sanitizedFileName: validation.sanitizedFileName,
      });

      try {
        const presigned = await createPresignedR2UploadUrl({
          objectKey,
          mimeType: validation.rule.canonicalMime,
          contentLength: declaredBytes,
          expiresInSeconds: 600,
        });

        const uploadToken = signPresignToken({
          ...baseTokenFields,
          objectKey: presigned.objectKey,
          bucket: presigned.bucket,
          storageProvider: 'cloudflare_r2',
          exp: Date.now() + presigned.expiresInSeconds * 1000,
        });

        return res.json({
          uploadId,
          uploadToken,
          uploadUrl: presigned.url,
          objectKey: presigned.objectKey,
          storageProvider: 'cloudflare_r2',
          expiresInSeconds: presigned.expiresInSeconds,
          expiresAt: presigned.expiresAt,
          requiredHeaders: {
            'Content-Type': validation.rule.canonicalMime,
          },
          category: validation.rule.category,
          maxBytesForType: validation.rule.maxBytes,
          originalFileName: validation.originalFileName,
        });
      } catch (err) {
        const summary = sanitizeErrorSummary(err);
        const debugCode = summary.code || summary.name || 'R2_PRESIGN_ERROR';
        console.error(
          '[EducationalFiles Presign] R2 error:',
          JSON.stringify({ debugCode, ...summary })
        );

        if (preferredMode === 'auto') {
          try {
            return await issueSupabasePresign(`r2_error:${debugCode}`);
          } catch (sbErr) {
            const sbSummary = sanitizeErrorSummary(sbErr);
            return res.status(502).json({
              code: 'STORAGE_PRESIGN_ERROR',
              error: `تعذر الرفع عبر Cloudflare R2 (${summary.message}) وعبر Supabase Storage (${sbSummary.message}).`,
              debugCode,
              detail: `${summary.message} | fallback: ${sbSummary.message}`,
            });
          }
        }

        return res.status(502).json({
          code: 'R2_PRESIGN_ERROR',
          error: `تعذر إنشاء رابط الرفع المباشر إلى Cloudflare R2: ${summary.message}`,
          debugCode,
          detail: summary.message,
        });
      }
    }
  );

  /**
   * POST /api/educational-files/confirm-upload
   * Verifies the signed uploadToken and actual stored object size (in R2 or Supabase Storage)
   * before committing atomically to Supabase DB.
   */
  router.post(
    '/confirm-upload',
    express.json({ limit: '64kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

      const payload = verifyPresignToken(req.body?.uploadToken);
      if (!payload) {
        return res.status(400).json({
          code: 'INVALID_UPLOAD_TOKEN',
          error: 'رمز تأكيد الرفع غير صالح أو منتهي الصلاحية.',
        });
      }

      const user = req.platformUser!;
      if (payload.ownerUid !== user.uid && !isAdminRole(user.role)) {
        return res.status(403).json({
          code: 'CONFIRM_UPLOAD_FORBIDDEN',
          error: 'غير مصرح لك بتأكيد عملية الرفع هذه.',
        });
      }

      const isSupabaseUpload =
        payload.storageProvider === 'supabase' ||
        isSupabaseStoredFile({ r2_bucket: payload.bucket, r2_object_key: payload.objectKey });

      if (!isSupabaseUpload && payload.bucket !== resolveR2Bucket()) {
        return res.status(400).json({ error: 'وجهة التخزين غير متطابقة.' });
      }

      const deleteUploaded = async (targetKey: string, targetBucket?: string) => {
        if (isSupabaseStoredFile({ r2_bucket: targetBucket, r2_object_key: targetKey })) {
          await deleteObjectFromSupabaseStorage(supabaseAdmin, targetKey).catch(() => {});
        } else if (isValidR2ObjectKey(targetKey)) {
          await runDeleteFromR2(targetKey).catch(() => {});
        }
      };

      const providedSha256 =
        typeof req.body?.checksumSha256 === 'string' && /^[a-f0-9]{64}$/i.test(req.body.checksumSha256.trim())
          ? req.body.checksumSha256.trim().toLowerCase()
          : '';

      try {
        const cleanObjectKey = isSupabaseUpload
          ? resolveSupabaseObjectPath(payload.objectKey)
          : payload.objectKey;
        const head = await headObjectWithDriver(supabaseAdmin, {
          objectKey: cleanObjectKey,
          bucket: payload.bucket,
          storageProvider: isSupabaseUpload ? 'supabase' : 'cloudflare_r2',
        });
        if (!head.exists) {
          return res.status(404).json({
            code: 'OBJECT_NOT_FOUND',
            error: 'لم يتم العثور على الملف في مساحة التخزين. يرجى إعادة المحاولة.',
          });
        }
        if (typeof head.contentLength === 'number' && head.contentLength !== payload.declaredBytes) {
          await deleteUploaded(payload.objectKey, payload.bucket);
          return res.status(400).json({
            code: 'SIZE_MISMATCH',
            error: 'حجم الملف المرفوع لا يطابق الحجم المعلن، وتم إلغاء العملية لأسباب أمنية.',
          });
        }

        const safeAuditMetadata = buildSafeAuditMetadata({
          uploadId: payload.uploadId,
          uploadMode: 'presigned_r2_put',
        });

        if (payload.replaceFileId) {
          const { data: existingRow, error: fetchErr } = await supabaseAdmin
            .from('educational_files')
            .select(INTERNAL_MUTATION_FETCH_COLUMNS)
            .eq('id', payload.replaceFileId)
            .maybeSingle();

          if (fetchErr || !existingRow) {
            await deleteUploaded(payload.objectKey, payload.bucket);
            return res.status(fetchErr ? 500 : 404).json({
              error: fetchErr ? 'تعذر التحقق من الملف المستهدف.' : 'الملف المطلوب استبداله غير موجود.',
            });
          }
          if (!canMutateFile(user, existingRow)) {
            await deleteUploaded(payload.objectKey, payload.bucket);
            return res.status(403).json({ error: 'تعذر التحقق من صلاحية الاستبدال.' });
          }

          const expectedVersionForReplace =
            payload.replaceExpectedVersion ?? Number(existingRow.version || 1);

          const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
            'edu_file_replace_with_audit',
            {
              p_file_id: payload.replaceFileId,
              p_expected_version: expectedVersionForReplace,
              p_title: payload.title,
              p_description: payload.description,
              p_subject_id: payload.subjectId,
              p_subject_name: payload.subjectName,
              p_chapter_id: payload.chapterId,
              p_chapter_name: payload.chapterName,
              p_unit_id: payload.unitId,
              p_lesson_id: payload.lessonId,
              p_lecture_name: payload.lectureName,
              p_topic: payload.topic,
              p_source_type: payload.sourceType,
              p_source_name: payload.sourceName,
              p_original_filename: payload.originalFileName,
              p_sanitized_filename: payload.sanitizedFileName,
              p_page_number: payload.pageNumber,
              p_page_range: payload.pageRange,
              p_file_category: payload.fileCategory,
              p_file_extension: payload.fileExtension,
              p_mime_type: payload.canonicalMime,
              p_size_bytes: head.contentLength ?? payload.declaredBytes,
              p_checksum_sha256: providedSha256 || null,
              p_integrity_verified: Boolean(head.etag),
              p_r2_bucket: payload.bucket,
              p_r2_object_key: payload.objectKey,
              p_r2_etag: head.etag ?? null,
              p_visibility: payload.visibility,
              p_actor_uid: user.uid,
              p_actor_role: payload.ownerRole,
              p_audit_metadata: safeAuditMetadata,
            }
          );

          const rpcCandidate = Array.isArray(rpcData) ? rpcData[0] : rpcData;
          const rpcPayload =
            rpcCandidate && typeof rpcCandidate === 'object'
              ? (rpcCandidate as Record<string, any>)
              : null;
          const updatedRow =
            rpcPayload && typeof rpcPayload.file === 'object' && rpcPayload.file !== null
              ? (rpcPayload.file as Record<string, any>)
              : rpcPayload?.id
                ? rpcPayload
                : null;

          if (rpcErr || !updatedRow) {
            await deleteUploaded(payload.objectKey, payload.bucket);
            const classified = classifyDbMutationError(
              rpcErr || new Error('Invalid RPC response payload'),
              'replace'
            );
            return res.status(classified.status).json({
              code: classified.code,
              error: classified.error,
              pgCode: classified.summary.code || undefined,
            });
          }

          const previousObjectKey =
            typeof rpcPayload?.previous_object_key === 'string'
              ? rpcPayload.previous_object_key
              : existingRow.r2_object_key;
          if (previousObjectKey && previousObjectKey !== payload.objectKey) {
            await deleteUploaded(
              previousObjectKey,
              typeof existingRow.r2_bucket === 'string' ? existingRow.r2_bucket : undefined
            );
          }

          return res.status(200).json({
            file: sanitizePublicFileRow(updatedRow, { canEdit: true, canDelete: true }),
            replaced: true,
          });
        }

        const safeSupabaseUserId =
          payload.supabaseUserId && SAFE_UUID_RE.test(payload.supabaseUserId)
            ? payload.supabaseUserId
            : null;

        const { row: insertedRow, error: insertErr } = await insertEducationalFileRecordWithFallback(
          supabaseAdmin,
          {
            title: payload.title,
            description: payload.description,
            subjectId: cleanOptionalUuid(payload.subjectId),
            subjectName: payload.subjectName,
            textbookId: cleanOptionalUuid(payload.textbookId),
            chapterId: payload.chapterId,
            chapterName: payload.chapterName,
            unitId: payload.unitId,
            lessonId: payload.lessonId,
            lectureName: payload.lectureName,
            topic: payload.topic,
            sourceType: payload.sourceType,
            sourceName: payload.sourceName,
            originalFileName: payload.originalFileName,
            sanitizedFileName: payload.sanitizedFileName,
            pageNumber: payload.pageNumber,
            pageRange: payload.pageRange,
            fileCategory: payload.fileCategory,
            fileExtension: payload.fileExtension,
            canonicalMime: payload.canonicalMime,
            sizeBytes: head.contentLength ?? payload.declaredBytes,
            checksumSha256: providedSha256 || null,
            integrityVerified: Boolean(head.etag || head.exists),
            storageProvider: isSupabaseUpload ? 'supabase' : 'cloudflare_r2',
            r2Bucket: isSupabaseUpload ? SUPABASE_BUCKET_DB_MARKER : payload.bucket,
            rawObjectKey: cleanObjectKey,
            r2Etag: head.etag ?? null,
            visibility: payload.visibility,
            actorUid: user.uid,
            actorRole: payload.ownerRole,
            uploaderName: cleanNullableText(user.displayName, 160),
            supabaseUserId: safeSupabaseUserId,
            auditMetadata: safeAuditMetadata,
          }
        );

        if (insertErr || !insertedRow || !insertedRow.id) {
          await deleteUploaded(cleanObjectKey, payload.bucket);
          const classified = classifyDbMutationError(
            insertErr || new Error('Invalid insert response payload'),
            'insert'
          );
          return res.status(classified.status).json({
            code: classified.code,
            error: classified.error,
            pgCode: classified.summary.code || undefined,
          });
        }

        return res.status(201).json({
          file: sanitizePublicFileRow(insertedRow, { canEdit: true, canDelete: true }),
          objectKey: cleanObjectKey,
          storageProvider: isSupabaseUpload ? 'supabase' : 'cloudflare_r2',
          replaced: false,
        });
      } catch (err) {
        console.error('[EducationalFiles ConfirmUpload] error:', JSON.stringify(sanitizeErrorSummary(err)));
        return res.status(500).json({ error: 'تعذر تأكيد وحفظ الملف المرفوع في قاعدة البيانات.' });
      }
    }
  );

  router.post(
    '/uploads/init',
    express.json({ limit: '128kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      if (process.env.VERCEL === '1') {
        return res.status(501).json({
          code: 'USE_PRESIGNED_UPLOAD',
          error:
            'الرفع المجزأ عبر القرص المؤقت غير مدعوم على Vercel. يرجى استخدام مسار الرفع المباشر (/api/educational-files/presign-upload و /confirm-upload).',
        });
      }
      const r2 = resolveR2Status();
      if (!r2.configured) {
        return res.status(503).json({
          error: 'إعدادات Cloudflare R2 غير مكتملة على الخادم.',
          code: 'R2_NOT_CONFIGURED',
        });
      }

      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

    // Fail fast before staging chunks or uploading to R2 if the table/schema is missing or outdated
    try {
      const { error: schemaErr } = await supabaseAdmin
        .from('educational_files')
        .select(
          'id, uploaded_by_supabase_id, r2_object_key, r2_etag, integrity_verified, version, replaced_at, updated_by_uid',
          { count: 'exact', head: true }
        );
      if (schemaErr) {
        if (isMissingEducationalFilesTableError(schemaErr) || isMissingColumnError(schemaErr)) {
          const classified = classifyDbMutationError(schemaErr, 'insert');
          console.warn(
            '[EducationalFiles Upload Init] Schema check failed:',
            JSON.stringify(classified.summary)
          );
          return res.status(classified.status).json({
            code: classified.code,
            error: classified.error,
          });
        }
      }
    } catch (schemaProbeErr) {
      console.warn(
        '[EducationalFiles Upload Init] Schema probe warning:',
        JSON.stringify(sanitizeErrorSummary(schemaProbeErr))
      );
    }

    const user = req.platformUser!;
    const body = req.body || {};

    const validation = validateDeclaredFile({
      fileName: String(body.fileName || ''),
      mimeType: String(body.mimeType || ''),
      totalBytes: Number(body.totalBytes),
    });

    if ('error' in validation) {
      return res.status(validation.status).json({ error: validation.error });
    }

    let replaceFileId: string | null = null;
    let replaceExpectedVersion: number | null = null;
    if (body.replaceFileId) {
      try {
        replaceFileId = assertValidUuid(body.replaceFileId);
      } catch {
        return res.status(400).json({ error: 'معرف الملف المستهدف للاستبدال غير صالح.' });
      }

      const parsedExpected = parseOptionalExpectedVersion(body.expectedVersion);
      if (!parsedExpected.ok) {
        return res.status(400).json({
          code: 'INVALID_EXPECTED_VERSION',
          error: parsedExpected.error,
        });
      }
      replaceExpectedVersion = parsedExpected.value ?? null;

      const { data: existingRow, error: fetchErr } = await supabaseAdmin
        .from('educational_files')
        .select('id, uploaded_by_uid, r2_object_key, version')
        .eq('id', replaceFileId)
        .maybeSingle();

      if (fetchErr) {
        return res.status(500).json({ error: 'تعذر التحقق من الملف المستهدف للاستبدال.' });
      }
      if (!existingRow) {
        return res.status(404).json({ error: 'الملف المطلوب استبداله غير موجود.' });
      }
      if (!canMutateFile(user, existingRow)) {
        return res.status(403).json({ error: 'غير مصرح لك باستبدال هذا الملف (يتطلب صلاحية المالك أو الإدارة).' });
      }
      if (
        replaceExpectedVersion !== null &&
        Number(existingRow.version) !== replaceExpectedVersion
      ) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'تم تعديل أو استبدال هذا الملف من جلسة أخرى. يرجى تحديث القائمة والمحاولة مجدداً.',
        });
      }
    }

    const subjectName = cleanText(body.subjectName, 120) || 'الرياضيات (السادس العلمي)';
    const topic = cleanText(body.topic, 160) || 'عام';
    const sourceName = cleanText(body.sourceName, 160) || 'المصدر الرسمي';
    const rawSourceType = cleanText(body.sourceType, 40) || 'textbook';
    const sourceType = VALID_SOURCE_TYPES.has(rawSourceType) ? rawSourceType : 'other';
    const rawVisibility = cleanText(body.visibility, 20) || 'published';
    const visibility = VALID_VISIBILITIES.has(rawVisibility)
      ? (rawVisibility as 'private' | 'published' | 'archived')
      : 'published';

    const title =
      cleanText(body.title, 200) ||
      cleanText(validation.originalFileName.replace(/\.[^.]+$/, ''), 200) ||
      'ملف تعليمي';

    const uploadId = crypto.randomUUID();
    const { dir, partPath } = getSessionPaths(uploadId);

    try {
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(partPath, Buffer.alloc(0));

      const now = Date.now();
      const actorRole = resolveVerifiedActorRole(user);
      if (!actorRole) {
        return res.status(403).json({
          code: 'UPLOAD_FORBIDDEN',
          error: 'غير مصرح لك برفع الملفات.',
          detail: `Role "${user.role}" is not permitted to upload educational files.`,
        });
      }

      const meta: R2UploadSessionMeta = {
        uploadId,
        ownerUid: user.uid,
        ownerEmail: user.email,
        ownerName: cleanNullableText(user.displayName, 160),
        ownerRole: actorRole,
        supabaseUserId: user.supabaseUserId,

        originalFileName: validation.originalFileName,
        sanitizedFileName: validation.sanitizedFileName,
        fileExtension: validation.rule.extension,
        fileCategory: validation.rule.category,
        canonicalMime: validation.rule.canonicalMime,
        declaredBytes: Number(body.totalBytes),
        receivedBytes: 0,
        chunkCount: 0,

        title,
        description: cleanNullableText(body.description, 1000),
        subjectId: cleanNullableText(body.subjectId, 120),
        subjectName,
        chapterId: cleanNullableText(body.chapterId, 120),
        chapterName: cleanNullableText(body.chapterName, 160),
        unitId: cleanNullableText(body.unitId, 120),
        lessonId: cleanNullableText(body.lessonId, 120),
        lectureName: cleanNullableText(body.lectureName, 160),
        topic,
        sourceType,
        sourceName,
        pageNumber: parsePageNumber(body.pageNumber),
        pageRange: cleanNullableText(body.pageRange, 60),
        visibility,

        replaceFileId,
        replaceExpectedVersion,

        createdAt: now,
        updatedAt: now,
      };

      await persistSessionMeta(meta);

      return res.json({
        uploadId,
        chunkSize: CHUNK_SIZE_BYTES,
        category: validation.rule.category,
        maxBytesForType: validation.rule.maxBytes,
        originalFileName: validation.originalFileName,
      });
    } catch (err) {
      console.error(
        '[EducationalFiles Upload Init] error:',
        JSON.stringify(sanitizeErrorSummary(err))
      );
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      return res.status(500).json({ error: 'تعذر تهيئة جلسة الرفع على الخادم.' });
    }
  }
);

/**
 * PUT /api/educational-files/uploads/:uploadId/chunk
 * Receives binary octet-stream chunks, verifies magic bytes on chunk 0, and stages cleanly.
 */
  router.put(
    '/uploads/:uploadId/chunk',
    r2ChunkLimiter,
    requirePlatformRoles(['teacher', 'admin']),
  express.raw({ type: 'application/octet-stream', limit: '16mb' }),
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    if (process.env.VERCEL === '1') {
      return res.status(501).json({
        code: 'USE_PRESIGNED_UPLOAD',
        error:
          'الرفع المجزأ غير مدعوم على Vercel. يرجى استخدام الرفع المباشر إلى R2 عبر presign-upload.',
      });
    }
    let validId: string;
    try {
      validId = assertValidUuid(req.params.uploadId);
    } catch {
      return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
    }

    const chunkBuffer = req.body;
    if (!Buffer.isBuffer(chunkBuffer) || chunkBuffer.length === 0) {
      return res.status(400).json({ error: 'بيانات الجزء المرفوع فارغة أو غير صالحة.' });
    }
    if (chunkBuffer.length > MAX_CHUNK_BYTES) {
      return res.status(413).json({ error: 'حجم الدفعة يتجاوز الحد الأقصى المسموح به.' });
    }

    const rawOffset = req.headers['x-chunk-offset'] ?? req.query.offset;
    const offset = Number(rawOffset);
    if (!Number.isInteger(offset) || offset < 0) {
      return res.status(400).json({ error: 'إزاحة البايتات (offset) غير صالحة.' });
    }

    const user = req.platformUser!;

    try {
      const result = await withSessionLock(validId, async () => {
        const meta = await loadSessionMeta(validId);
        if (!meta) {
          return { status: 404 as const, body: { error: 'جلسة الرفع غير موجودة أو انتهت صلاحيتها.' } };
        }

        if (meta.ownerUid !== user.uid && !isAdminRole(user.role)) {
          return { status: 403 as const, body: { error: 'غير مصرح لك بالوصول إلى جلسة الرفع هذه.' } };
        }

        // Idempotent retry protection
        if (offset < meta.receivedBytes && offset + chunkBuffer.length <= meta.receivedBytes) {
          return {
            status: 200 as const,
            body: {
              uploadId: validId,
              receivedBytes: meta.receivedBytes,
              declaredBytes: meta.declaredBytes,
              percent: Math.min(100, Math.round((meta.receivedBytes / meta.declaredBytes) * 100)),
            },
          };
        }

        if (offset !== meta.receivedBytes) {
          return {
            status: 409 as const,
            body: { error: 'تسلسل أجزاء الملف غير متزامن.', expectedOffset: meta.receivedBytes },
          };
        }

        if (offset + chunkBuffer.length > meta.declaredBytes) {
          return {
            status: 413 as const,
            body: { error: 'حجم البيانات المستلمة يتجاوز حجم الملف المعلن.' },
          };
        }

        if (offset === 0 && !verifyMagicHeader(meta.fileExtension, chunkBuffer)) {
          const { dir } = getSessionPaths(validId);
          activeSessions.delete(validId);
          await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
          return {
            status: 400 as const,
            body: {
              error: `محتوى الملف لا يطابق الصيغة المعلنة (${meta.fileExtension.toUpperCase()}). تم رفض الملف لأسباب أمنية.`,
            },
          };
        }

        const { partPath } = getSessionPaths(validId);
        const fh = await fs.promises.open(partPath, 'r+');
        try {
          await fh.write(chunkBuffer, 0, chunkBuffer.length, offset);
        } finally {
          await fh.close();
        }

        meta.receivedBytes = offset + chunkBuffer.length;
        meta.chunkCount += 1;
        meta.updatedAt = Date.now();
        await persistSessionMeta(meta);

        return {
          status: 200 as const,
          body: {
            uploadId: validId,
            receivedBytes: meta.receivedBytes,
            declaredBytes: meta.declaredBytes,
            percent: Math.min(100, Math.round((meta.receivedBytes / meta.declaredBytes) * 100)),
          },
        };
      });

      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[EducationalFiles Chunk] error:', JSON.stringify(sanitizeErrorSummary(err)));
      return res.status(500).json({ error: 'تعذر حفظ جزء الملف على الخادم.' });
    }
  }
);

/**
 * POST /api/educational-files/uploads/:uploadId/complete
 * Verifies integrity & SHA-256, uploads stream to Cloudflare R2, saves record in Supabase,
 * and cleans up old R2 object if replacing an existing file.
 */
  router.post(
    '/uploads/:uploadId/complete',
    express.json({ limit: '32kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      let validId: string;
      try {
        validId = assertValidUuid(req.params.uploadId);
      } catch {
        return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
      }

      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

    const user = req.platformUser!;
    const actorRole = resolveVerifiedActorRole(user);
    if (!actorRole) {
      return res.status(403).json({ error: 'غير مصرح لك بإتمام رفع الملفات.' });
    }
    const expectedSha256 = cleanText(req.body?.expectedSha256, 64).toLowerCase();
    const parsedCompleteExpectedVersion = parseOptionalExpectedVersion(req.body?.expectedVersion);
    if (!parsedCompleteExpectedVersion.ok) {
      return res.status(400).json({
        code: 'INVALID_EXPECTED_VERSION',
        error: parsedCompleteExpectedVersion.error,
      });
    }

    try {
      const outcome = await withSessionLock(validId, async () => {
        const meta = await loadSessionMeta(validId);
        if (!meta) {
          return { status: 404 as const, body: { error: 'جلسة الرفع غير موجودة.' } };
        }

        if (meta.ownerUid !== user.uid && actorRole !== 'admin') {
          return { status: 403 as const, body: { error: 'غير مصرح لك بإتمام جلسة الرفع هذه.' } };
        }

        const { dir, partPath } = getSessionPaths(validId);
        try {
          const stat = await fs.promises.stat(partPath).catch(() => null);
          if (!stat || stat.size !== meta.declaredBytes || meta.receivedBytes !== meta.declaredBytes) {
            return {
              status: 400 as const,
              body: { error: 'الملف المرفوع غير مكتمل. يرجى إعادة المحاولة.' },
            };
          }

          const integrity = await verifyCompletedFileIntegrity(partPath, meta.fileExtension);
          if ('reason' in integrity) {
            return { status: 400 as const, body: { error: integrity.reason } };
          }

          if (expectedSha256 && /^[a-f0-9]{64}$/.test(expectedSha256) && expectedSha256 !== integrity.sha256) {
            return {
              status: 400 as const,
              body: { error: 'فشل التحقق من سلامة الملف (عدم تطابق بصمة SHA-256).' },
            };
          }

          // For replacement, verify target exists, ownership, and optimistic version BEFORE uploading to R2
          let replaceTarget: Record<string, any> | null = null;
          let expectedVersionForReplace: number | null = null;
          if (meta.replaceFileId) {
            const { data: existingRow, error: existingErr } = await supabaseAdmin
              .from('educational_files')
              .select('id, uploaded_by_uid, r2_object_key, version')
              .eq('id', meta.replaceFileId)
              .maybeSingle();

            if (existingErr) {
              const classified = classifyDbMutationError(existingErr, 'replace');
              return {
                status: classified.status,
                body: { code: classified.code, error: classified.error },
              };
            }
            if (!existingRow) {
              return {
                status: 404 as const,
                body: { code: 'FILE_NOT_FOUND', error: 'الملف المطلوب استبداله غير موجود.' },
              };
            }
            if (!canMutateFile(user, existingRow)) {
              return {
                status: 403 as const,
                body: { error: 'تعذر التحقق من صلاحية الاستبدال.' },
              };
            }

            expectedVersionForReplace =
              parsedCompleteExpectedVersion.value ??
              meta.replaceExpectedVersion ??
              Number(existingRow.version || 1);

            if (
              !Number.isInteger(expectedVersionForReplace) ||
              expectedVersionForReplace < 1
            ) {
              return {
                status: 400 as const,
                body: {
                  code: 'INVALID_EXPECTED_VERSION',
                  error: 'رقم الإصدار المتوقع (expectedVersion) غير صالح.',
                },
              };
            }

            if (Number(existingRow.version) !== expectedVersionForReplace) {
              return {
                status: 409 as const,
                body: {
                  code: 'VERSION_CONFLICT',
                  error: 'تم تعديل أو استبدال هذا الملف من جلسة أخرى. يرجى تحديث القائمة والمحاولة مجدداً.',
                },
              };
            }

            replaceTarget = existingRow;
          }

          const objectKey = buildR2ObjectKey({
            category: meta.fileCategory,
            subjectName: meta.subjectName,
            sanitizedFileName: meta.sanitizedFileName,
          });

          const r2Result = await runUploadToR2({
            objectKey,
            filePath: partPath,
            contentType: meta.canonicalMime,
            contentLength: stat.size,
            metadata: {
              'sha256': integrity.sha256,
              'uploader-uid': user.uid,
              'category': meta.fileCategory,
            },
          });

          const normalizedUploaderName = cleanNullableText(meta.ownerName, 160);
          const safeAuditMetadata = buildSafeAuditMetadata({
            uploadId: meta.uploadId,
          });

          // Commit atomically via Supabase SECURITY DEFINER RPC; on failure delete ONLY the newly uploaded object
          if (meta.replaceFileId && replaceTarget && expectedVersionForReplace !== null) {
            const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
              'edu_file_replace_with_audit',
              {
                p_file_id: meta.replaceFileId,
                p_expected_version: expectedVersionForReplace,
                p_title: cleanText(meta.title, 200) || 'ملف تعليمي',
                p_description: cleanNullableText(meta.description, 1000),
                p_subject_id: cleanNullableText(meta.subjectId, 120),
                p_subject_name: cleanText(meta.subjectName, 120) || 'الرياضيات (السادس العلمي)',
                p_chapter_id: cleanNullableText(meta.chapterId, 120),
                p_chapter_name: cleanNullableText(meta.chapterName, 160),
                p_unit_id: cleanNullableText(meta.unitId, 120),
                p_lesson_id: cleanNullableText(meta.lessonId, 120),
                p_lecture_name: cleanNullableText(meta.lectureName, 160),
                p_topic: cleanText(meta.topic, 160) || 'عام',
                p_source_type: meta.sourceType,
                p_source_name: cleanText(meta.sourceName, 160) || 'المصدر الرسمي',
                p_original_filename: meta.originalFileName,
                p_sanitized_filename: meta.sanitizedFileName,
                p_page_number: meta.pageNumber,
                p_page_range: cleanNullableText(meta.pageRange, 60),
                p_file_category: meta.fileCategory,
                p_file_extension: meta.fileExtension,
                p_mime_type: meta.canonicalMime,
                p_size_bytes: stat.size,
                p_checksum_sha256: integrity.sha256,
                p_integrity_verified: true,
                p_r2_bucket: r2Result.bucket,
                p_r2_object_key: r2Result.objectKey,
                p_r2_etag: r2Result.etag,
                p_visibility: meta.visibility,
                p_actor_uid: user.uid,
                p_actor_role: actorRole,
                p_audit_metadata: safeAuditMetadata,
              }
            );

            const rpcPayload = rpcData as Record<string, any> | null;
            const updatedRow =
              rpcPayload && typeof rpcPayload.file === 'object' && rpcPayload.file !== null
                ? (rpcPayload.file as Record<string, any>)
                : null;

            if (rpcErr || !updatedRow) {
              if (
                r2Result.objectKey !== replaceTarget.r2_object_key &&
                isValidR2ObjectKey(r2Result.objectKey)
              ) {
                await runDeleteFromR2(r2Result.objectKey).catch((cleanupErr) => {
                  console.warn(
                    '[EducationalFiles Replace] Failed to roll back new R2 key:',
                    JSON.stringify(sanitizeErrorSummary(cleanupErr))
                  );
                });
              }
              const classified = classifyDbMutationError(
                rpcErr || new Error('Invalid RPC response payload'),
                'replace'
              );
              console.error(
                '[EducationalFiles Replace RPC Error]:',
                JSON.stringify(classified.summary)
              );
              return {
                status: classified.status,
                body: {
                  code: classified.code,
                  error: classified.error,
                },
              };
            }

            // Best-effort post-commit removal of previous R2 object (never leaked in HTTP response)
            const previousObjectKey =
              typeof rpcPayload?.previous_object_key === 'string'
                ? rpcPayload.previous_object_key
                : replaceTarget.r2_object_key;
            if (
              previousObjectKey &&
              previousObjectKey !== r2Result.objectKey &&
              isValidR2ObjectKey(previousObjectKey)
            ) {
              await runDeleteFromR2(previousObjectKey).catch((e) => {
                console.warn(
                  '[EducationalFiles Replace] Failed to remove old R2 key:',
                  JSON.stringify(sanitizeErrorSummary(e))
                );
              });
            }

            return {
              status: 200 as const,
              body: {
                file: sanitizePublicFileRow(updatedRow, {
                  canEdit: true,
                  canDelete: true,
                }),
                replaced: true,
              },
            };
          }

          const safeSupabaseUserId =
            meta.supabaseUserId && SAFE_UUID_RE.test(meta.supabaseUserId)
              ? meta.supabaseUserId
              : null;

          const { data: rawInsertedRow, error: rpcErr } = await supabaseAdmin.rpc(
            'edu_file_create_with_audit',
            {
              p_title: cleanText(meta.title, 200) || 'ملف تعليمي',
              p_description: cleanNullableText(meta.description, 1000),
              p_subject_id: cleanNullableText(meta.subjectId, 120),
              p_subject_name: cleanText(meta.subjectName, 120) || 'الرياضيات (السادس العلمي)',
              p_chapter_id: cleanNullableText(meta.chapterId, 120),
              p_chapter_name: cleanNullableText(meta.chapterName, 160),
              p_unit_id: cleanNullableText(meta.unitId, 120),
              p_lesson_id: cleanNullableText(meta.lessonId, 120),
              p_lecture_name: cleanNullableText(meta.lectureName, 160),
              p_topic: cleanText(meta.topic, 160) || 'عام',
              p_source_type: meta.sourceType,
              p_source_name: cleanText(meta.sourceName, 160) || 'المصدر الرسمي',
              p_original_filename: meta.originalFileName,
              p_sanitized_filename: meta.sanitizedFileName,
              p_page_number: meta.pageNumber,
              p_page_range: cleanNullableText(meta.pageRange, 60),
              p_file_category: meta.fileCategory,
              p_file_extension: meta.fileExtension,
              p_mime_type: meta.canonicalMime,
              p_size_bytes: stat.size,
              p_checksum_sha256: integrity.sha256,
              p_integrity_verified: true,
              p_r2_bucket: r2Result.bucket,
              p_r2_object_key: r2Result.objectKey,
              p_r2_etag: r2Result.etag,
              p_visibility: meta.visibility,
              p_actor_uid: user.uid,
              p_actor_role: actorRole,
              p_uploader_name: normalizedUploaderName,
              p_uploaded_by_supabase_id: safeSupabaseUserId,
              p_audit_metadata: safeAuditMetadata,
            }
          );

          const rawCandidate = Array.isArray(rawInsertedRow) ? rawInsertedRow[0] : rawInsertedRow;
          const insertedRow =
            rawCandidate && typeof rawCandidate === 'object'
              ? ((rawCandidate as Record<string, any>).file &&
                typeof (rawCandidate as Record<string, any>).file === 'object' &&
                !Array.isArray((rawCandidate as Record<string, any>).file)
                  ? ((rawCandidate as Record<string, any>).file as Record<string, any>)
                  : (rawCandidate as Record<string, any>))
              : null;

          if (rpcErr || !insertedRow || !insertedRow.id) {
            if (isValidR2ObjectKey(r2Result.objectKey)) {
              await runDeleteFromR2(r2Result.objectKey).catch((cleanupErr) => {
                console.warn(
                  '[EducationalFiles Insert] Failed to roll back new R2 key:',
                  JSON.stringify(sanitizeErrorSummary(cleanupErr))
                );
              });
            }
            const classified = classifyDbMutationError(
              rpcErr || new Error('Invalid RPC response payload'),
              'insert'
            );
            console.error(
              '[EducationalFiles Insert RPC Error]:',
              JSON.stringify(classified.summary)
            );
            return {
              status: classified.status,
              body: {
                code: classified.code,
                error: classified.error,
                pgCode: classified.summary.code || undefined,
              },
            };
          }

          return {
            status: 201 as const,
            body: {
              file: sanitizePublicFileRow(insertedRow, {
                canEdit: true,
                canDelete: true,
              }),
              replaced: false,
            },
          };
        } finally {
          activeSessions.delete(validId);
          await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
        }
      });

      return res.status(outcome.status).json(outcome.body);
    } catch (err: any) {
      console.error('[EducationalFiles Complete] error:', JSON.stringify(sanitizeErrorSummary(err)));
      return res.status(500).json({ error: err?.message || 'تعذر إتمام رفع الملف إلى Cloudflare R2.' });
    }
  }
);

/**
 * DELETE /api/educational-files/uploads/:uploadId
 * Cancels an in-progress staged upload cleanly.
 */
  router.delete(
    '/uploads/:uploadId',
    requirePlatformRoles(['teacher', 'admin']),
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    let validId: string;
    try {
      validId = assertValidUuid(req.params.uploadId);
    } catch {
      return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
    }

    try {
      const meta = await loadSessionMeta(validId);
      if (meta && meta.ownerUid !== req.platformUser!.uid && req.platformUser!.role !== 'admin') {
        return res.status(403).json({ error: 'غير مصرح لك بإلغاء جلسة الرفع هذه.' });
      }
      const { dir } = getSessionPaths(validId);
      activeSessions.delete(validId);
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'تعذر إلغاء جلسة الرفع.' });
    }
  }
);

/**
 * POST /api/educational-files/:id/signed-url
 * Strictly staff-only (teacher/admin). Students are DENIED (403) for BOTH inline and attachment modes.
 * Validates storage invariants and writes audit log fail-closed BEFORE issuing a short-lived R2 URL.
 */
  router.post(
    '/:id/signed-url',
    express.json({ limit: '16kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      let fileId: string;
      try {
        fileId = assertValidUuid(req.params.id);
      } catch {
        return res.status(400).json({ error: 'معرف الملف غير صالح.' });
      }

      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

      const user = req.platformUser!;
      const mode = req.body?.mode === 'attachment' ? 'attachment' : 'inline';

      try {
        const { data: fileRow, error } = await supabaseAdmin
          .from('educational_files')
          .select(INTERNAL_SIGNED_URL_FETCH_COLUMNS)
          .eq('id', fileId)
          .maybeSingle();

        if (error) {
          return res.status(500).json({ error: 'تعذر التحقق من بيانات الملف.' });
        }
        if (!fileRow) {
          return res.status(404).json({ error: 'الملف غير موجود.' });
        }

        // Teachers may only access signed URLs for their own files or published files; admins access all
        if (
          user.role === 'teacher' &&
          fileRow.uploaded_by_uid !== user.uid &&
          fileRow.visibility !== 'published'
        ) {
          return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذا الملف الخاص.' });
        }

        const isSbFile = isSupabaseStoredFile(fileRow);
        if (!isSbFile) {
          const r2 = resolveR2Status();
          if (!r2.configured) {
            return res.status(503).json({ error: 'خدمة التخزين Cloudflare R2 غير مهيأة على الخادم.' });
          }
        }

        const expectedBucket = resolveR2Bucket();
        const metadataCheck = validateStoredFileForSignedUrl(fileRow, expectedBucket);
        if (!metadataCheck.ok) {
          console.error(
            '[EducationalFiles Signed URL] Invalid storage metadata:',
            JSON.stringify({ fileId, reason: metadataCheck.reason })
          );
          return res.status(500).json({
            code: 'INVALID_STORAGE_METADATA',
            error: 'بيانات التخزين لهذا الملف غير صالحة لإصدار رابط مؤقت.',
          });
        }

        // Write audit record BEFORE generating/returning the signed URL (fail-closed)
        const auditRes = await writeEducationalFileAuditLog(supabaseAdmin, {
          file_id: fileRow.id,
          file_version: Number(fileRow.version),
          action: 'SIGNED_URL_ISSUED',
          actor_uid: user.uid,
          actor_role: isAdminRole(user.role) ? 'admin' : user.role,
          new_object_key: fileRow.r2_object_key,
          metadata: { mode },
        });

        if (!auditRes.ok) {
          console.error(
            '[EducationalFiles Audit Error] SIGNED_URL_ISSUED:',
            JSON.stringify(auditRes.summary)
          );
          return res.status(503).json({
            code: 'AUDIT_LOG_FAILED',
            error: 'تعذر توثيق عملية الوصول في سجل التدقيق.',
          });
        }

        const signed = isSbFile
          ? await createSignedSupabaseDownloadUrl(supabaseAdmin, {
              objectKey: fileRow.r2_object_key,
              fileName: fileRow.original_filename || fileRow.sanitized_filename,
              disposition: mode,
            })
          : await runCreateSignedUrl({
              objectKey: fileRow.r2_object_key,
              fileName: fileRow.original_filename || fileRow.sanitized_filename,
              mimeType: fileRow.mime_type,
              expectedBucket,
              disposition: mode,
            });

        return res.json({
          url: signed.url,
          expiresInSeconds: signed.expiresInSeconds,
          expiresAt: signed.expiresAt,
          fileName: fileRow.original_filename,
          mimeType: fileRow.mime_type,
          fileCategory: fileRow.file_category,
          storageProvider: isSbFile ? 'supabase' : 'cloudflare_r2',
        });
      } catch (err) {
        console.error('[EducationalFiles Signed URL] error:', JSON.stringify(sanitizeErrorSummary(err)));
        return res.status(500).json({ error: 'تعذر توليد الرابط المؤقت الآمن للملف.' });
      }
    }
  );

/**
 * PATCH /api/educational-files/:id
 * Updates allowlisted metadata atomically via edu_file_update_metadata_with_audit (Teacher owner or Admin).
 */
  router.patch(
    '/:id',
    express.json({ limit: '64kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      let fileId: string;
      try {
        fileId = assertValidUuid(req.params.id);
      } catch {
        return res.status(400).json({ error: 'معرف الملف غير صالح.' });
      }

      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

      const user = req.platformUser!;
      const actorRole = resolveVerifiedActorRole(user);
      if (!actorRole) {
        return res.status(403).json({ error: 'غير مصرح لك بتعديل الملفات.' });
      }

      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};
      const parsedExpected = parseOptionalExpectedVersion(body.expectedVersion);
      if (!parsedExpected.ok) {
        return res.status(400).json({
          code: 'INVALID_EXPECTED_VERSION',
          error: parsedExpected.error,
        });
      }

      try {
        const { data: existing, error: fetchErr } = await supabaseAdmin
          .from('educational_files')
          .select(INTERNAL_MUTATION_FETCH_COLUMNS)
          .eq('id', fileId)
          .maybeSingle();

      if (fetchErr) {
        return res.status(500).json({ error: 'تعذر جلب سجل الملف.' });
      }
      if (!existing) {
        return res.status(404).json({ error: 'الملف غير موجود.' });
      }
      if (!canMutateFile(user, existing)) {
        return res.status(403).json({ error: 'غير مصرح لك بتعديل هذا الملف.' });
      }

      const patch: Record<string, any> = {};

      if (body.title !== undefined) {
        const title = cleanText(body.title, 200);
        if (!title) return res.status(400).json({ error: 'عنوان الملف لا يمكن أن يكون فارغاً.' });
        patch.title = title;
      }
      if (body.description !== undefined) patch.description = cleanNullableText(body.description, 1000);
      if (body.subjectId !== undefined) patch.subject_id = cleanNullableText(body.subjectId, 120);
      if (body.subjectName !== undefined) patch.subject_name = cleanText(body.subjectName, 120) || existing.subject_name;
      if (body.chapterId !== undefined) patch.chapter_id = cleanNullableText(body.chapterId, 120);
      if (body.chapterName !== undefined) patch.chapter_name = cleanNullableText(body.chapterName, 160);
      if (body.unitId !== undefined) patch.unit_id = cleanNullableText(body.unitId, 120);
      if (body.lessonId !== undefined) patch.lesson_id = cleanNullableText(body.lessonId, 120);
      if (body.lectureName !== undefined) patch.lecture_name = cleanNullableText(body.lectureName, 160);
      if (body.topic !== undefined) patch.topic = cleanText(body.topic, 160) || 'عام';
      if (body.sourceType !== undefined && VALID_SOURCE_TYPES.has(String(body.sourceType))) {
        patch.source_type = String(body.sourceType);
      }
      if (body.sourceName !== undefined) patch.source_name = cleanText(body.sourceName, 160) || existing.source_name;
      if (body.pageNumber !== undefined) patch.page_number = parsePageNumber(body.pageNumber);
      if (body.pageRange !== undefined) patch.page_range = cleanNullableText(body.pageRange, 60);
      if (body.visibility !== undefined && VALID_VISIBILITIES.has(String(body.visibility))) {
        patch.visibility = String(body.visibility);
      }

      if (Object.keys(patch).length === 0) {
        return res.status(400).json({
          code: 'EMPTY_PATCH',
          error: 'لا توجد حقول صالحة لتحديث بيانات الملف.',
        });
      }

      const { data: rawUpdated, error: rpcErr } = await supabaseAdmin.rpc(
        'edu_file_update_metadata_with_audit',
        {
          p_file_id: fileId,
          p_patch: patch,
          p_actor_uid: user.uid,
          p_actor_role: actorRole,
          p_expected_version: parsedExpected.value ?? null,
          p_audit_metadata: buildSafeAuditMetadata({}),
        }
      );

      const updated =
        rawUpdated && typeof rawUpdated === 'object' && !Array.isArray(rawUpdated)
          ? (rawUpdated as Record<string, any>)
          : null;

      if (rpcErr || !updated || !updated.id) {
        const classified = classifyDbMutationError(
          rpcErr || new Error('Invalid RPC response payload'),
          'update'
        );
        console.error(
          '[EducationalFiles PATCH RPC Error]:',
          JSON.stringify(classified.summary)
        );
        return res.status(classified.status).json({
          code: classified.code,
          error: classified.error,
        });
      }

      return res.json({
        file: sanitizePublicFileRow(updated, {
          canEdit: true,
          canDelete: true,
        }),
      });
    } catch (err) {
      console.error('[EducationalFiles PATCH] error:', JSON.stringify(sanitizeErrorSummary(err)));
      return res.status(500).json({ error: 'حدث خطأ أثناء تعديل بيانات الملف.' });
    }
  }
);

/**
 * DELETE /api/educational-files/:id
 * Commits catalog deletion + audit atomically via edu_file_delete_with_audit FIRST,
 * then removes the private R2 object best-effort (Teacher owner or Admin).
 */
  router.delete(
    '/:id',
    express.json({ limit: '16kb' }),
    requirePlatformRoles(['teacher', 'admin']),
    async (req: PlatformAuthenticatedRequest, res: Response) => {
      let fileId: string;
      try {
        fileId = assertValidUuid(req.params.id);
      } catch {
        return res.status(400).json({ error: 'معرف الملف غير صالح.' });
      }

      const supabaseAdmin = resolveSupabase();
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'خدمة Supabase غير مهيأة على الخادم.' });
      }

      const user = req.platformUser!;
      const actorRole = resolveVerifiedActorRole(user);
      if (!actorRole) {
        return res.status(403).json({ error: 'غير مصرح لك بحذف الملفات.' });
      }

      const rawExpectedVersion = req.body?.expectedVersion ?? req.query?.expectedVersion;
      const parsedExpected = parseOptionalExpectedVersion(rawExpectedVersion);
      if (!parsedExpected.ok) {
        return res.status(400).json({
          code: 'INVALID_EXPECTED_VERSION',
          error: parsedExpected.error,
        });
      }

      try {
        const { data: existing, error: fetchErr } = await supabaseAdmin
          .from('educational_files')
          .select(INTERNAL_MUTATION_FETCH_COLUMNS)
          .eq('id', fileId)
          .maybeSingle();

        if (fetchErr) {
          return res.status(500).json({ error: 'تعذر التحقق من سجل الملف.' });
        }
        if (!existing) {
          return res.status(404).json({ error: 'الملف غير موجود.' });
        }
        if (!canMutateFile(user, existing)) {
          return res.status(403).json({ error: 'غير مصرح لك بحذف هذا الملف (يتطلب صلاحية المالك أو الإدارة).' });
        }

        if (existing.r2_object_key && !isValidR2ObjectKey(existing.r2_object_key)) {
          console.error(
            '[EducationalFiles DELETE] Invalid object key refused:',
            JSON.stringify({ fileId })
          );
          return res.status(500).json({
            code: 'INVALID_STORAGE_METADATA',
            error: 'بيانات التخزين لهذا الملف غير صالحة للحذف الآمن.',
          });
        }

        const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
          'edu_file_delete_with_audit',
          {
            p_file_id: fileId,
            p_actor_uid: user.uid,
            p_actor_role: actorRole,
            p_expected_version: parsedExpected.value ?? null,
            p_audit_metadata: buildSafeAuditMetadata({}),
          }
        );

        const rpcPayload =
          rpcData && typeof rpcData === 'object' && !Array.isArray(rpcData)
            ? (rpcData as Record<string, any>)
            : null;

        if (rpcErr || !rpcPayload || rpcPayload.deleted !== true) {
          const classified = classifyDbMutationError(
            rpcErr || new Error('Invalid RPC response payload'),
            'delete'
          );
          console.error(
            '[EducationalFiles DELETE RPC Error]:',
            JSON.stringify(classified.summary)
          );
          return res.status(classified.status).json({
            code: classified.code,
            error: classified.error,
          });
        }

        // Best-effort post-commit deletion dispatching by provider
        const previousObjectKey =
          typeof rpcPayload.previous_object_key === 'string'
            ? rpcPayload.previous_object_key
            : existing.r2_object_key;
        if (previousObjectKey) {
          const isSbPrev = isSupabaseStoredFile({
            r2_bucket: typeof existing.r2_bucket === 'string' ? existing.r2_bucket : null,
            r2_object_key: previousObjectKey,
          });
          if (isSbPrev) {
            await deleteObjectFromSupabaseStorage(supabaseAdmin, previousObjectKey).catch((e) => {
              console.warn(
                '[EducationalFiles DELETE] Post-commit Supabase cleanup warning:',
                JSON.stringify(sanitizeErrorSummary(e))
              );
            });
          } else if (isValidR2ObjectKey(previousObjectKey) && resolveR2Status().configured) {
            await runDeleteFromR2(previousObjectKey).catch((e) => {
              console.warn(
                '[EducationalFiles DELETE] Post-commit R2 cleanup warning:',
                JSON.stringify(sanitizeErrorSummary(e))
              );
            });
          }
        }

        return res.json({ success: true, id: fileId });
      } catch (err) {
        console.error('[EducationalFiles DELETE] error:', JSON.stringify(sanitizeErrorSummary(err)));
        return res.status(500).json({ error: 'حدث خطأ أثناء حذف الملف.' });
      }
    }
  );

  return router;
}

export const educationalFilesRouter = createEducationalFilesRouter();

export { getR2BucketName };
