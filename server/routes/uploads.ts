import crypto from 'crypto';
import express, { RequestHandler, Response, Router } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { adminDb } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import { createRateLimiter, extractClientIp } from '../middleware/security';

export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB (1,073,741,824 bytes)
export const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB binary chunks
export const MAX_CHUNK_BYTES = 16 * 1024 * 1024; // 16 MB hard cap per single chunk request

const SAFE_UPLOAD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UPLOAD_ROOT_DIR = path.resolve(os.tmpdir(), 'mear-large-uploads');
const SESSIONS_DIR = path.resolve(UPLOAD_ROOT_DIR, 'sessions');
const READY_DIR = path.resolve(UPLOAD_ROOT_DIR, 'ready');

if (process.env.VERCEL !== '1') {
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    fs.mkdirSync(READY_DIR, { recursive: true });
  } catch {
    // Ignore on read-only serverless environments
  }
}

export type UploadPurpose = 'ai_extraction' | 'textbook_file' | 'curriculum_pdf';

interface UploadSessionMeta {
  uploadId: string;
  ownerUid: string;
  ownerEmail?: string;
  fileName: string;
  mimeType: string;
  purpose: UploadPurpose;
  declaredBytes: number;
  receivedBytes: number;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CompletedUploadRecord {
  uploadId: string;
  ownerUid: string;
  fileName: string;
  mimeType: string;
  purpose: UploadPurpose;
  sizeBytes: number;
  sha256: string;
  persistent: boolean;
  filePath: string;
  createdAt: number;
}

const activeSessions = new Map<string, UploadSessionMeta>();
const sessionLocks = new Map<string, Promise<void>>();

const uploaderRoles = ['admin', 'super_admin', 'editor', 'teacher'];

const chunkUploadLimiter = createRateLimiter({
  name: 'large_upload_chunks',
  windowMs: 60_000,
  maxRequests: 2000, // Allows high-speed 1GB chunked transfer without false 429s
  message: 'تم إرسال عدد كبير جداً من أجزاء الرفع دفعة واحدة. تمهل لحظة ثم استكمل.',
  keyGenerator: (req) => `chunk:${extractClientIp(req)}:${(req as AuthenticatedRequest).user?.uid || 'anon'}`,
});

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('INVALID_STORAGE_PATH');
  }
  return resolved;
}

function assertValidUploadId(uploadId: string): string {
  const clean = String(uploadId || '').trim();
  if (!SAFE_UPLOAD_ID_RE.test(clean)) {
    throw new Error('INVALID_UPLOAD_ID');
  }
  return clean;
}

function sanitizeFileName(raw: unknown): string {
  const base = path.basename(String(raw || 'document.pdf').trim() || 'document.pdf');
  const cleaned = base.replace(/[\r\n\0<>:"/\\|?*]+/g, '_').slice(0, 180).trim();
  if (!cleaned) return 'document.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function hasPdfMagicSignature(buf: Buffer): boolean {
  if (!buf || buf.length < 5) return false;
  const scanLimit = Math.min(buf.length - 5, 1024);
  for (let i = 0; i <= scanLimit; i++) {
    if (
      buf[i] === 0x25 && // %
      buf[i + 1] === 0x50 && // P
      buf[i + 2] === 0x44 && // D
      buf[i + 3] === 0x46 && // F
      buf[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

function getSessionPaths(uploadId: string) {
  const validId = assertValidUploadId(uploadId);
  const dir = resolveConfinedPath(SESSIONS_DIR, validId);
  return {
    dir,
    partPath: resolveConfinedPath(dir, 'payload.part'),
    metaPath: resolveConfinedPath(dir, 'meta.json'),
  };
}

function getReadyPaths(uploadId: string) {
  const validId = assertValidUploadId(uploadId);
  return {
    filePath: resolveConfinedPath(READY_DIR, `${validId}.pdf`),
    metaPath: resolveConfinedPath(READY_DIR, `${validId}.meta.json`),
  };
}

async function loadSessionMeta(uploadId: string): Promise<UploadSessionMeta | null> {
  const cached = activeSessions.get(uploadId);
  if (cached) return cached;
  try {
    const { metaPath } = getSessionPaths(uploadId);
    const raw = await fs.promises.readFile(metaPath, 'utf8');
    const parsed = JSON.parse(raw) as UploadSessionMeta;
    activeSessions.set(uploadId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

async function persistSessionMeta(meta: UploadSessionMeta): Promise<void> {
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

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function getCompletedUploadFile(
  uploadId: string,
  requesterUid?: string,
  allowCrossUser = false
): Promise<CompletedUploadRecord | null> {
  let validId: string;
  try {
    validId = assertValidUploadId(uploadId);
  } catch {
    return null;
  }

  const { filePath, metaPath } = getReadyPaths(validId);
  try {
    const [rawMeta, stat] = await Promise.all([
      fs.promises.readFile(metaPath, 'utf8'),
      fs.promises.stat(filePath),
    ]);
    const meta = JSON.parse(rawMeta) as Omit<CompletedUploadRecord, 'filePath'>;
    if (!allowCrossUser && (!requesterUid || meta.ownerUid !== requesterUid)) {
      return null;
    }
    return {
      ...meta,
      sizeBytes: stat.size,
      filePath,
    };
  } catch {
    return null;
  }
}

export interface TextbookReferenceStatus {
  linked: boolean;
  published: boolean;
}

export interface UploadsRouterDeps {
  authenticateUser?: RequestHandler;
  requireRolesMiddleware?: (roles: string[]) => RequestHandler;
  resolveUserRole?: (user: any) => Promise<string | null>;
  inspectTextbookReference?: (
    uploadId: string,
    includeUnpublished: boolean
  ) => Promise<TextbookReferenceStatus>;
}

const ADMIN_ROLES = new Set(['admin', 'super_admin']);
const STAFF_ROLES = new Set(['super_admin', 'admin', 'supervisor', 'teacher', 'editor']);
const UPLOADER_STAFF_ROLES = new Set(['super_admin', 'admin', 'editor', 'teacher']);

export function extractUploadIdFromFileRef(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split(/[?#]/)[0];
  }

  const match = pathname.match(
    /^\/api\/uploads\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i
  );
  return match ? match[1].toLowerCase() : null;
}

async function defaultResolveUserRole(user: any): Promise<string | null> {
  const verifiedUid = String(user?.uid || '').trim();
  if (!verifiedUid || !adminDb) return null;

  const roleDoc = await adminDb.collection('userRoles').doc(verifiedUid).get();
  if (roleDoc.exists) {
    const role = String(roleDoc.data()?.role || '').trim();
    return role || null;
  }

  if (isSuperAdminEmail(user?.email, user?.email_verified)) {
    return 'super_admin';
  }

  return 'student';
}

export interface BookDocumentPointer {
  collection: 'textbooks' | 'curriculumBookEditions';
  docId: string;
}

const MAX_POINTER_CACHE_ENTRIES = 2000;
const defaultBookPointerCache = new Map<string, BookDocumentPointer>();

function setBoundedPointer(
  cache: Map<string, BookDocumentPointer>,
  uploadId: string,
  pointer: BookDocumentPointer
): void {
  if (cache.has(uploadId)) {
    cache.delete(uploadId);
  } else if (cache.size >= MAX_POINTER_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(uploadId, pointer);
}

export function matchBookDocumentReference(
  collectionName: 'textbooks' | 'curriculumBookEditions',
  data: any,
  normalizedUploadId: string
): boolean {
  if (!data || typeof data !== 'object') return false;

  if (collectionName === 'curriculumBookEditions') {
    return (
      extractUploadIdFromFileRef(data.pdfFileUrl) === normalizedUploadId ||
      extractUploadIdFromFileRef(data.pdfUrl) === normalizedUploadId ||
      extractUploadIdFromFileRef(data.fileUrl) === normalizedUploadId
    );
  }

  if (extractUploadIdFromFileRef(data.pdfUrl) === normalizedUploadId) return true;
  if (extractUploadIdFromFileRef(data.fileUrl) === normalizedUploadId) return true;

  if (Array.isArray(data.chapterSources)) {
    for (const src of data.chapterSources) {
      if (extractUploadIdFromFileRef(src?.pdfUrl) === normalizedIdSafe(normalizedUploadId)) {
        return true;
      }
    }
  }
  return false;
}

function normalizedIdSafe(id: string): string {
  return String(id || '').trim().toLowerCase();
}

export async function inspectTextbookReferenceWithDb(
  db: FirebaseFirestore.Firestore | null,
  uploadId: string,
  _includeUnpublished: boolean,
  pointerCache: Map<string, BookDocumentPointer> = defaultBookPointerCache
): Promise<TextbookReferenceStatus> {
  if (!db) {
    throw new Error('DATABASE_UNAVAILABLE');
  }

  const normalizedId = normalizedIdSafe(uploadId);
  const canonicalPath = `/api/uploads/files/${normalizedId}`;

  let linked = false;

  const verifyBookDoc = async (
    collectionName: 'textbooks' | 'curriculumBookEditions',
    docSnap: { id: string; exists?: boolean; data: () => any }
  ): Promise<TextbookReferenceStatus> => {
    const exists = docSnap.exists === undefined ? true : Boolean(docSnap.exists);
    if (!exists) return { linked: false, published: false };
    const data = docSnap.data();
    if (!matchBookDocumentReference(collectionName, data, normalizedId)) {
      return { linked: false, published: false };
    }
    const isPublished = data?.status === 'published';
    if (isPublished) {
      setBoundedPointer(pointerCache, normalizedId, {
        collection: collectionName,
        docId: docSnap.id,
      });
    }
    return {
      linked: true,
      published: isPublished,
    };
  };

  // Tier 0: Pointer-only memory hint -> ALWAYS performs live 1-doc read & live status verification
  const cachedPointer = pointerCache.get(normalizedId);
  if (cachedPointer) {
    const liveSnap = await db
      .collection(cachedPointer.collection)
      .doc(cachedPointer.docId)
      .get();
    const verified = await verifyBookDoc(cachedPointer.collection, liveSnap);
    if (verified.published) {
      return verified;
    }
    // Cached target is no longer published or link was removed; evict stale pointer and continue
    pointerCache.delete(normalizedId);
    if (verified.linked) {
      linked = true;
    }
  }

  const absorbSnapshot = async (
    collectionName: 'textbooks' | 'curriculumBookEditions',
    snap: { docs: Array<{ id: string; data: () => any }> }
  ): Promise<boolean> => {
    for (const docSnap of snap.docs) {
      const check = await verifyBookDoc(collectionName, docSnap);
      if (check.linked) {
        linked = true;
        if (check.published) {
          return true;
        }
      }
    }
    return false;
  };

  const runPaginatedTargetedQuery = async (
    collectionName: 'textbooks' | 'curriculumBookEditions',
    baseQuery: FirebaseFirestore.Query,
    pageSize = 10,
    maxPages = 20
  ): Promise<boolean> => {
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    for (let page = 0; page < maxPages; page++) {
      let pagedQuery = baseQuery.limit(pageSize);
      if (cursor) {
        pagedQuery = pagedQuery.startAfter(cursor);
      }
      const snap = await pagedQuery.get();
      if (await absorbSnapshot(collectionName, snap)) {
        return true;
      }
      if (snap.docs.length < pageSize) {
        break;
      }
      cursor = snap.docs[snap.docs.length - 1];
    }
    return false;
  };

  // Tier 1: Dedicated uploadFileRefs/{uploadId} pointer -> verified live against target book doc
  const refSnap = await db.collection('uploadFileRefs').doc(normalizedId).get();
  if (refSnap.exists) {
    const refData = refSnap.data() || {};
    const targetCollection =
      refData.targetCollection === 'curriculumBookEditions'
        ? 'curriculumBookEditions'
        : refData.targetCollection === 'textbooks'
        ? 'textbooks'
        : null;
    const targetDocId = typeof refData.targetDocId === 'string' ? refData.targetDocId.trim() : '';

    if (targetCollection && targetDocId) {
      const targetSnap = await db.collection(targetCollection).doc(targetDocId).get();
      const verified = await verifyBookDoc(targetCollection, targetSnap);
      if (verified.published) {
        return verified;
      }
      // If linked as draft (or link removed), do NOT return early; another published book may reference uploadId
      if (verified.linked) {
        linked = true;
      }
    }
  }

  // Tier 2: Targeted indexed equality / array-contains queries with cursor pagination (never truncated at 10 docs)
  const textbooksCol = db.collection('textbooks');
  const targetedTextbookQueries: Array<FirebaseFirestore.Query> = [
    textbooksCol
      .where('pdfUrl', '==', canonicalPath)
      .select('status', 'pdfUrl', 'fileUrl', 'chapterSources'),
    textbooksCol
      .where('fileUrl', '==', canonicalPath)
      .select('status', 'pdfUrl', 'fileUrl', 'chapterSources'),
    textbooksCol
      .where('chapterSourceUploadIds', 'array-contains', normalizedId)
      .select('status', 'pdfUrl', 'fileUrl', 'chapterSources'),
  ];

  for (const baseQuery of targetedTextbookQueries) {
    if (await runPaginatedTargetedQuery('textbooks', baseQuery, 10, 20)) {
      return { linked: true, published: true };
    }
  }

  const editionsCol = db.collection('curriculumBookEditions');
  const targetedEditionQueries: Array<FirebaseFirestore.Query> = [
    editionsCol
      .where('pdfFileUrl', '==', canonicalPath)
      .select('status', 'pdfFileUrl', 'pdfUrl', 'fileUrl'),
    editionsCol
      .where('pdfUrl', '==', canonicalPath)
      .select('status', 'pdfFileUrl', 'pdfUrl', 'fileUrl'),
    editionsCol
      .where('fileUrl', '==', canonicalPath)
      .select('status', 'pdfFileUrl', 'pdfUrl', 'fileUrl'),
  ];

  for (const baseQuery of targetedEditionQueries) {
    if (await runPaginatedTargetedQuery('curriculumBookEditions', baseQuery, 10, 20)) {
      return { linked: true, published: true };
    }
  }

  // Tier 3: Bounded legacy compatibility for multi_chapter_pdf books without uploadFileRefs/chapterSourceUploadIds
  // Always checked if no published match was found yet (even if linked as draft in Tier 1/2)
  if (
    await runPaginatedTargetedQuery(
      'textbooks',
      textbooksCol
        .where('sourceMode', '==', 'multi_chapter_pdf')
        .select('status', 'chapterSources'),
      25,
      20
    )
  ) {
    return { linked: true, published: true };
  }

  return { linked, published: false };
}

async function defaultInspectTextbookReference(
  uploadId: string,
  includeUnpublished: boolean
): Promise<TextbookReferenceStatus> {
  return inspectTextbookReferenceWithDb(adminDb, uploadId, includeUnpublished);
}

export async function cleanupCompletedUploadIfTransient(uploadId: string): Promise<void> {
  try {
    const validId = assertValidUploadId(uploadId);
    const { filePath, metaPath } = getReadyPaths(validId);
    const rawMeta = await fs.promises.readFile(metaPath, 'utf8').catch(() => '');
    if (rawMeta) {
      const meta = JSON.parse(rawMeta) as Partial<CompletedUploadRecord>;
      if (meta.persistent) return;
    }
    await Promise.all([
      fs.promises.rm(filePath, { force: true }).catch(() => {}),
      fs.promises.rm(metaPath, { force: true }).catch(() => {}),
    ]);
  } catch {
    // Ignore invalid IDs during cleanup
  }
}

async function pruneExpiredUploads(): Promise<void> {
  const now = Date.now();
  const SESSION_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for incomplete uploads
  const TRANSIENT_READY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for AI temp files

  try {
    const sessionEntries = await fs.promises.readdir(SESSIONS_DIR, { withFileTypes: true });
    for (const entry of sessionEntries) {
      if (!entry.isDirectory() || !SAFE_UPLOAD_ID_RE.test(entry.name)) continue;
      const { dir, metaPath } = getSessionPaths(entry.name);
      const stat = await fs.promises.stat(metaPath).catch(() => null);
      if (!stat || now - stat.mtimeMs > SESSION_TTL_MS) {
        activeSessions.delete(entry.name);
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }

  try {
    const readyEntries = await fs.promises.readdir(READY_DIR, { withFileTypes: true });
    for (const entry of readyEntries) {
      if (!entry.isFile() || !entry.name.endsWith('.meta.json')) continue;
      const uploadId = entry.name.replace(/\.meta\.json$/, '');
      if (!SAFE_UPLOAD_ID_RE.test(uploadId)) continue;
      const { filePath, metaPath } = getReadyPaths(uploadId);
      const raw = await fs.promises.readFile(metaPath, 'utf8').catch(() => '');
      if (!raw) continue;
      const meta = JSON.parse(raw) as Partial<CompletedUploadRecord>;
      if (!meta.persistent && now - Number(meta.createdAt || 0) > TRANSIENT_READY_TTL_MS) {
        await Promise.all([
          fs.promises.rm(filePath, { force: true }).catch(() => {}),
          fs.promises.rm(metaPath, { force: true }).catch(() => {}),
        ]);
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

// Run background cleanup periodically only in long-lived non-Vercel runtimes
if (!process.env.VERCEL) {
  const cleanupTimer = setInterval(() => {
    void pruneExpiredUploads();
  }, 30 * 60 * 1000);
  cleanupTimer.unref?.();
}

export function createUploadsRouter(deps: UploadsRouterDeps = {}): Router {
  const router = Router();
  const authenticateUser = deps.authenticateUser || authenticateFirebaseUser;
  const withRoles = deps.requireRolesMiddleware || requireRoles;
  const resolveUserRole = deps.resolveUserRole || defaultResolveUserRole;
  const inspectTextbookReference =
    deps.inspectTextbookReference || defaultInspectTextbookReference;

  router.use(authenticateUser);

  /**
   * POST /api/uploads/init
   * Initializes a streaming chunked upload session supporting PDFs up to 1 GB.
   */
  router.post(
    '/init',
    express.json({ limit: '64kb' }),
    withRoles(uploaderRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    if (process.env.VERCEL === '1') {
      return res.status(501).json({
        code: 'SERVERLESS_CHUNKED_UPLOAD_UNSUPPORTED',
        error:
          'الرفع المجزأ عبر القرص المؤقت غير مدعوم على بيئة Vercel Serverless. يرجى استخدام الرفع المباشر عبر روابط R2 الموقّعة.',
      });
    }
    try {
      const body = req.body || {};
      const fileName = sanitizeFileName(body.fileName);
      const declaredBytes = Number(body.totalBytes);
      const mimeType = String(body.mimeType || 'application/pdf').trim().toLowerCase();
      const rawPurpose = String(body.purpose || 'ai_extraction').trim();
      const purpose: UploadPurpose =
        rawPurpose === 'textbook_file' || rawPurpose === 'curriculum_pdf'
          ? rawPurpose
          : 'ai_extraction';

      if (!Number.isFinite(declaredBytes) || declaredBytes <= 0) {
        return res.status(400).json({ error: 'حجم الملف غير صالح.' });
      }
      if (declaredBytes > MAX_UPLOAD_BYTES) {
        return res.status(413).json({
          error: 'حجم الملف يتجاوز الحد الأقصى المسموح به (1 جيجابايت).',
          maxUploadBytes: MAX_UPLOAD_BYTES,
        });
      }
      if (mimeType && mimeType !== 'application/pdf' && !mimeType.includes('pdf')) {
        return res.status(400).json({ error: 'يُسمح برفع ملفات بصيغة PDF فقط.' });
      }

      const uploadId = crypto.randomUUID();
      const { dir, partPath } = getSessionPaths(uploadId);
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(partPath, Buffer.alloc(0));

      const now = Date.now();
      const meta: UploadSessionMeta = {
        uploadId,
        ownerUid: req.user.uid,
        ownerEmail: req.user.email,
        fileName,
        mimeType: 'application/pdf',
        purpose,
        declaredBytes,
        receivedBytes: 0,
        chunkCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      await persistSessionMeta(meta);

      return res.json({
        uploadId,
        fileName,
        chunkSize: CHUNK_SIZE_BYTES,
        maxUploadBytes: MAX_UPLOAD_BYTES,
        declaredBytes,
      });
    } catch (err: any) {
      console.error('[Upload Init Error]:', err);
      return res.status(500).json({ error: 'تعذر تهيئة جلسة الرفع على الخادم.' });
    }
  }
);

/**
 * PUT /api/uploads/:uploadId/chunk
 * Receives raw binary octet-stream chunks sequentially and streams them directly to disk.
 */
  router.put(
    '/:uploadId/chunk',
    chunkUploadLimiter,
    withRoles(uploaderRoles),
  express.raw({ type: 'application/octet-stream', limit: '16mb' }),
  async (req: AuthenticatedRequest, res: Response) => {
    let validId: string;
    try {
      validId = assertValidUploadId(req.params.uploadId);
    } catch {
      return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
    }

    const chunkBuffer = req.body;
    if (!Buffer.isBuffer(chunkBuffer) || chunkBuffer.length === 0) {
      return res.status(400).json({ error: 'بيانات الجزء المرفوع فارغة أو غير صالحة.' });
    }
    if (chunkBuffer.length > MAX_CHUNK_BYTES) {
      return res.status(413).json({ error: 'حجم الجزء يتجاوز الحد الأقصى للدفعة الواحدة (16 ميجابايت).' });
    }

    const rawOffsetHeader = req.headers['x-chunk-offset'] ?? req.query.offset;
    const offset = Number(rawOffsetHeader);
    if (!Number.isInteger(offset) || offset < 0) {
      return res.status(400).json({ error: 'إزاحة البايتات (offset) غير صالحة.' });
    }

    try {
      const result = await withSessionLock(validId, async () => {
        const meta = await loadSessionMeta(validId);
        if (!meta) {
          return { status: 404 as const, body: { error: 'جلسة الرفع غير موجودة أو انتهت صلاحيتها.' } };
        }

        const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
        if (meta.ownerUid !== req.user.uid && !isAdmin) {
          return { status: 403 as const, body: { error: 'غير مصرح لك بالوصول إلى جلسة الرفع هذه.' } };
        }

        // Idempotent handling if client retries the exact last acknowledged chunk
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
            body: {
              error: 'تسلسل أجزاء الرفع غير متزامن.',
              expectedOffset: meta.receivedBytes,
            },
          };
        }

        if (offset + chunkBuffer.length > meta.declaredBytes || offset + chunkBuffer.length > MAX_UPLOAD_BYTES) {
          return {
            status: 413 as const,
            body: { error: 'إجمالي حجم البيانات المرفوعة يتجاوز الحجم المعلن أو الحد الأقصى (1 جيجابايت).' },
          };
        }

        if (offset === 0 && !hasPdfMagicSignature(chunkBuffer)) {
          const { dir } = getSessionPaths(validId);
          activeSessions.delete(validId);
          await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
          return {
            status: 400 as const,
            body: { error: 'الملف المحدد ليس ملف PDF صالحاً (ترويسة %PDF- مفقودة).' },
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

        const percent = Math.min(
          100,
          Math.round((meta.receivedBytes / Math.max(1, meta.declaredBytes)) * 100)
        );

        return {
          status: 200 as const,
          body: {
            uploadId: validId,
            receivedBytes: meta.receivedBytes,
            declaredBytes: meta.declaredBytes,
            percent,
            chunkCount: meta.chunkCount,
          },
        };
      });

      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error('[Upload Chunk Error]:', err);
      return res.status(500).json({ error: 'تعذر كتابة جزء الملف على الخادم.' });
    }
  }
);

/**
 * POST /api/uploads/:uploadId/complete
 * Verifies assembled byte length, computes streaming SHA-256, and finalizes the uploaded PDF on disk.
 */
  router.post(
    '/:uploadId/complete',
    express.json({ limit: '32kb' }),
    withRoles(uploaderRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    let validId: string;
    try {
      validId = assertValidUploadId(req.params.uploadId);
    } catch {
      return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
    }

    try {
      const outcome = await withSessionLock(validId, async () => {
        const meta = await loadSessionMeta(validId);
        if (!meta) {
          return { status: 404 as const, body: { error: 'جلسة الرفع غير موجودة.' } };
        }

        const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
        if (meta.ownerUid !== req.user.uid && !isAdmin) {
          return { status: 403 as const, body: { error: 'غير مصرح لك بإتمام جلسة الرفع هذه.' } };
        }

        const { dir, partPath } = getSessionPaths(validId);
        const stat = await fs.promises.stat(partPath).catch(() => null);
        if (!stat || stat.size !== meta.declaredBytes || meta.receivedBytes !== meta.declaredBytes) {
          return {
            status: 400 as const,
            body: {
              error: `الملف المرفوع غير مكتمل (${stat?.size || 0} من أصل ${meta.declaredBytes} بايت).`,
            },
          };
        }

        const sha256 = await computeFileSha256(partPath);
        const { filePath, metaPath } = getReadyPaths(validId);
        await fs.promises.rename(partPath, filePath);

        const completedRecord: Omit<CompletedUploadRecord, 'filePath'> = {
          uploadId: validId,
          ownerUid: meta.ownerUid,
          fileName: meta.fileName,
          mimeType: meta.mimeType,
          purpose: meta.purpose,
          sizeBytes: stat.size,
          sha256,
          persistent: meta.purpose === 'textbook_file',
          createdAt: Date.now(),
        };
        await fs.promises.writeFile(metaPath, JSON.stringify(completedRecord), 'utf8');

        activeSessions.delete(validId);
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});

        return {
          status: 200 as const,
          body: {
            uploadId: validId,
            fileName: meta.fileName,
            sizeBytes: stat.size,
            sha256,
            fileUrl: `/api/uploads/files/${validId}`,
          },
        };
      });

      return res.status(outcome.status).json(outcome.body);
    } catch (err: any) {
      console.error('[Upload Complete Error]:', err);
      return res.status(500).json({ error: 'تعذر التحقق من اكتمال الملف المرفوع.' });
    }
  }
);

/**
 * DELETE /api/uploads/:uploadId
 * Cancels an in-progress upload or removes a staged file cleanly.
 */
  router.delete(
    '/:uploadId',
    withRoles(uploaderRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    let validId: string;
    try {
      validId = assertValidUploadId(req.params.uploadId);
    } catch {
      return res.status(400).json({ error: 'معرف جلسة الرفع غير صالح.' });
    }

    try {
      const meta = await loadSessionMeta(validId);
      const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
      if (meta && meta.ownerUid !== req.user.uid && !isAdmin) {
        return res.status(403).json({ error: 'غير مصرح لك بحذف هذه الجلسة.' });
      }

      const { dir } = getSessionPaths(validId);
      const { filePath, metaPath } = getReadyPaths(validId);
      activeSessions.delete(validId);

      await Promise.all([
        fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}),
        fs.promises.rm(filePath, { force: true }).catch(() => {}),
        fs.promises.rm(metaPath, { force: true }).catch(() => {}),
      ]);

      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'تعذر إلغاء جلسة الرفع.' });
    }
  }
);

  /**
   * GET /api/uploads/files/:uploadId
   * Streams authorized PDFs with HTTP Byte-Range (206 Partial Content) support for PDF.js.
   * Default-deny authorization: checks authoritative Firestore role, ownership, and publication status.
   */
  router.get('/files/:uploadId', async (req: AuthenticatedRequest, res: Response) => {
    const requesterUid = String(req.user?.uid || '').trim();
    if (!requesterUid) {
      return res.status(401).json({ error: 'Unauthenticated' });
    }

    let validId: string;
    try {
      validId = assertValidUploadId(req.params.uploadId);
    } catch {
      return res.status(404).json({ error: 'الملف المطلوب غير متوفر.' });
    }

    const safeResolveRole = async (): Promise<string | null> => {
      try {
        return await resolveUserRole(req.user);
      } catch {
        return null;
      }
    };

    const record = await getCompletedUploadFile(validId, undefined, true);
    if (!record) {
      // If an incomplete draft upload session exists, deny non-admin / non-owner callers with 403
      const sessionMeta = await loadSessionMeta(validId);
      if (sessionMeta) {
        const role = await safeResolveRole();
        const isAdmin = role !== null && ADMIN_ROLES.has(role);
        const isOwner =
          role !== null &&
          UPLOADER_STAFF_ROLES.has(role) &&
          sessionMeta.ownerUid === requesterUid;
        if (!isAdmin && !isOwner) {
          return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذا الملف.' });
        }
      }
      return res.status(404).json({ error: 'الملف المطلوب غير متوفر.' });
    }

    const role = await safeResolveRole();
    if (!role) {
      return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذا الملف.' });
    }

    const isAdmin = ADMIN_ROLES.has(role);
    const isStaff = STAFF_ROLES.has(role);
    const isOwner = UPLOADER_STAFF_ROLES.has(role) && record.ownerUid === requesterUid;

    let textbookRef: TextbookReferenceStatus = { linked: false, published: false };
    if (record.purpose === 'textbook_file') {
      try {
        textbookRef = await inspectTextbookReference(validId, isStaff && !isAdmin);
      } catch {
        // Default-deny for non-admin if publication status cannot be verified
        if (!isAdmin && !isOwner) {
          return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذا الملف.' });
        }
        textbookRef = { linked: false, published: false };
      }
    }

    const isPublishedTextbook = record.purpose === 'textbook_file' && textbookRef.published;
    const isAuthorized =
      isAdmin ||
      isOwner ||
      (isStaff && record.purpose === 'textbook_file' && textbookRef.linked) ||
      isPublishedTextbook;

    if (!isAuthorized) {
      return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذا الملف.' });
    }

    const totalSize = record.sizeBytes;
    const safeAsciiName = record.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${safeAsciiName}"`);
    res.setHeader(
      'Cache-Control',
      isPublishedTextbook ? 'private, max-age=3600' : 'private, no-store'
    );

    const rangeHeader = req.headers.range;
    if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-');
      let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
      let end = rawEnd ? Number.parseInt(rawEnd, 10) : totalSize - 1;

      if (rawStart === '' && rawEnd) {
        // Suffix byte range: bytes=-500
        const suffixLen = Number.parseInt(rawEnd, 10);
        start = Math.max(0, totalSize - suffixLen);
        end = totalSize - 1;
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end < start ||
        start >= totalSize
      ) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }

      end = Math.min(end, totalSize - 1);
      const chunkSize = end - start + 1;

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkSize));

      const stream = fs.createReadStream(record.filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', String(totalSize));
    const stream = fs.createReadStream(record.filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    return stream.pipe(res);
  });

  return router;
}

export const uploadsRouter = createUploadsRouter();
