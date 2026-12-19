import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express, { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth';
import {
  BookDocumentPointer,
  createUploadsRouter,
  extractUploadIdFromFileRef,
  getCompletedUploadFile,
  inspectTextbookReferenceWithDb,
  TextbookReferenceStatus,
} from '../uploads';

type RoleName =
  | 'student'
  | 'parent'
  | 'teacher'
  | 'editor'
  | 'supervisor'
  | 'admin'
  | 'super_admin';

interface MockActor {
  uid: string;
  role: RoleName;
  email?: string;
}

const ACTORS: Record<string, MockActor> = {
  student1: { uid: 'student-1', role: 'student', email: 'student1@example.test' },
  teacher1: { uid: 'teacher-1', role: 'teacher', email: 'teacher1@example.test' },
  teacher2: { uid: 'teacher-2', role: 'teacher', email: 'teacher2@example.test' },
  editor1: { uid: 'editor-1', role: 'editor', email: 'editor1@example.test' },
  admin1: { uid: 'admin-1', role: 'admin', email: 'admin1@example.test' },
};

const SAMPLE_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  'ascii'
);

interface FakeStoreStats {
  docGets: Array<{ collection: string; docId: string }>;
  queries: Array<{
    collection: string;
    filters: Array<{ field: string; op: string; value: any }>;
    limit?: number;
    returnedCount: number;
  }>;
  totalDocsReturned: number;
}

function createStrictSpyFirestore() {
  const collections = new Map<string, Map<string, Record<string, any>>>();
  let failOnAnyOperation = false;

  const stats: FakeStoreStats = {
    docGets: [],
    queries: [],
    totalDocsReturned: 0,
  };

  const getColMap = (name: string) => {
    let m = collections.get(name);
    if (!m) {
      m = new Map();
      collections.set(name, m);
    }
    return m;
  };

  const makeQuery = (
    colName: string,
    filters: Array<{ field: string; op: string; value: any }> = [],
    selectedFields?: string[],
    limitNum?: number,
    startAfterId?: string
  ): any => ({
    where(field: string, op: string, value: any) {
      return makeQuery(
        colName,
        [...filters, { field, op, value }],
        selectedFields,
        limitNum,
        startAfterId
      );
    },
    select(...fields: string[]) {
      return makeQuery(colName, filters, fields, limitNum, startAfterId);
    },
    limit(n: number) {
      return makeQuery(colName, filters, selectedFields, n, startAfterId);
    },
    startAfter(docSnap: { id: string }) {
      return makeQuery(colName, filters, selectedFields, limitNum, docSnap.id);
    },
    async get() {
      if (failOnAnyOperation) {
        throw new Error('FIRESTORE_UNAVAILABLE');
      }

      // Enforce that full-collection scans (or status-only full-book scans) NEVER happen!
      const isForbiddenScan =
        filters.length === 0 ||
        filters.every((f) => f.field === 'status');
      if (isForbiddenScan) {
        throw new Error(
          `FULL_COLLECTION_SCAN_FORBIDDEN on ${colName} with filters=${JSON.stringify(filters)}`
        );
      }

      const colMap = getColMap(colName);
      const matched: Array<{ id: string; exists: boolean; data: () => any }> = [];

      let passedCursor = !startAfterId;
      for (const [id, docData] of colMap.entries()) {
        if (!passedCursor) {
          if (id === startAfterId) passedCursor = true;
          continue;
        }
        const ok = filters.every((f) => {
          const val = docData[f.field];
          if (f.op === '==') return val === f.value;
          if (f.op === 'array-contains') return Array.isArray(val) && val.includes(f.value);
          return false;
        });
        if (ok) {
          matched.push({
            id,
            exists: true,
            data: () => ({ ...docData }),
          });
          if (limitNum && matched.length >= limitNum) break;
        }
      }

      stats.queries.push({
        collection: colName,
        filters,
        limit: limitNum,
        returnedCount: matched.length,
      });
      stats.totalDocsReturned += matched.length;
      return { docs: matched, empty: matched.length === 0, size: matched.length };
    },
  });

  const db: any = {
    collection(colName: string) {
      return {
        doc(docId: string) {
          return {
            async get() {
              if (failOnAnyOperation) {
                throw new Error('FIRESTORE_UNAVAILABLE');
              }
              stats.docGets.push({ collection: colName, docId });
              const data = getColMap(colName).get(docId);
              if (data) {
                stats.totalDocsReturned += 1;
                return { id: docId, exists: true, data: () => ({ ...data }) };
              }
              return { id: docId, exists: false, data: () => undefined };
            },
          };
        },
        where(field: string, op: string, value: any) {
          return makeQuery(colName, [{ field, op, value }]);
        },
        select(...fields: string[]) {
          return makeQuery(colName, [], fields);
        },
        limit(n: number) {
          return makeQuery(colName, [], undefined, n);
        },
        async get() {
          return makeQuery(colName).get();
        },
      };
    },
  };

  return {
    db: db as FirebaseFirestore.Firestore,
    setDoc(colName: string, id: string, data: Record<string, any>) {
      getColMap(colName).set(id, data);
    },
    deleteDoc(colName: string, id: string) {
      getColMap(colName).delete(id);
    },
    setFail(shouldFail: boolean) {
      failOnAnyOperation = shouldFail;
    },
    resetStats() {
      stats.docGets = [];
      stats.queries = [];
      stats.totalDocsReturned = 0;
    },
    getStats(): FakeStoreStats {
      return {
        docGets: [...stats.docGets],
        queries: [...stats.queries],
        totalDocsReturned: stats.totalDocsReturned,
      };
    },
  };
}

describe('GET /api/uploads/files/:uploadId authorization & upload lifecycle', () => {
  let server: http.Server;
  let baseUrl = '';
  const createdUploadIds: string[] = [];

  const mockTextbooks = new Map<string, TextbookReferenceStatus>();
  let failRoleLookup = false;
  let failTextbookLookup = false;

  let publishedBookUploadId = '';
  let draftBookUploadId = '';
  let unlinkedTextbookUploadId = '';
  let aiExtractionUploadId = '';
  let curriculumPdfUploadId = '';
  let incompleteSessionUploadId = '';

  async function apiRequest(
    actorKey: keyof typeof ACTORS | null,
    path: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: Buffer | string;
    } = {}
  ) {
    const headers: Record<string, string> = { ...(options.headers || {}) };
    if (actorKey) {
      headers['x-test-actor'] = actorKey;
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body as any,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json };
  }

  async function uploadCompletePdf(
    actorKey: keyof typeof ACTORS,
    purpose: 'ai_extraction' | 'textbook_file' | 'curriculum_pdf',
    fileName = 'sample.pdf'
  ): Promise<string> {
    const initRes = await apiRequest(actorKey, '/api/uploads/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName,
        totalBytes: SAMPLE_PDF_BYTES.length,
        mimeType: 'application/pdf',
        purpose,
      }),
    });
    assert.equal(initRes.status, 200, `init failed: ${initRes.text}`);
    const uploadId = initRes.json.uploadId as string;
    createdUploadIds.push(uploadId);

    const chunkRes = await apiRequest(actorKey, `/api/uploads/${uploadId}/chunk`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-chunk-offset': '0',
      },
      body: SAMPLE_PDF_BYTES,
    });
    assert.equal(chunkRes.status, 200, `chunk failed: ${chunkRes.text}`);

    const completeRes = await apiRequest(actorKey, `/api/uploads/${uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(completeRes.status, 200, `complete failed: ${completeRes.text}`);
    return uploadId;
  }

  before(async () => {
    const app = express();

    const router = createUploadsRouter({
      authenticateUser: (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        const actorKey = String(req.headers['x-test-actor'] || '');
        const actor = ACTORS[actorKey];
        if (!actor) {
          return res.status(401).json({ error: 'Missing authentication token' });
        }
        req.user = {
          uid: actor.uid,
          email: actor.email,
          email_verified: true,
        };
        next();
      },
      requireRolesMiddleware: (allowedRoles: string[]) => {
        return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
          const actorKey = String(req.headers['x-test-actor'] || '');
          const actor = ACTORS[actorKey];
          if (!actor || !allowedRoles.includes(actor.role)) {
            return res.status(403).json({ error: 'Forbidden' });
          }
          req.userRole = actor.role;
          next();
        };
      },
      resolveUserRole: async (user: any) => {
        if (failRoleLookup) throw new Error('MOCK_FIRESTORE_ERROR');
        const found = Object.values(ACTORS).find((a) => a.uid === user?.uid);
        return found ? found.role : 'student';
      },
      inspectTextbookReference: async (uploadId: string, includeUnpublished: boolean) => {
        if (failTextbookLookup) throw new Error('MOCK_FIRESTORE_ERROR');
        const entry = mockTextbooks.get(uploadId.toLowerCase());
        if (!entry) return { linked: false, published: false };
        if (!includeUnpublished) {
          return entry.published
            ? { linked: true, published: true }
            : { linked: false, published: false };
        }
        return entry;
      },
    });

    app.use('/api/uploads', router);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    publishedBookUploadId = await uploadCompletePdf('teacher1', 'textbook_file', 'math-published.pdf');
    mockTextbooks.set(publishedBookUploadId, { linked: true, published: true });

    draftBookUploadId = await uploadCompletePdf('teacher1', 'textbook_file', 'math-draft.pdf');
    mockTextbooks.set(draftBookUploadId, { linked: true, published: false });

    unlinkedTextbookUploadId = await uploadCompletePdf('teacher1', 'textbook_file', 'unlinked.pdf');
    aiExtractionUploadId = await uploadCompletePdf('teacher1', 'ai_extraction', 'secret-ai.pdf');
    curriculumPdfUploadId = await uploadCompletePdf('teacher1', 'curriculum_pdf', 'secret-curr.pdf');

    const sessionRes = await apiRequest('teacher1', '/api/uploads/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'incomplete-draft.pdf',
        totalBytes: SAMPLE_PDF_BYTES.length * 2,
        mimeType: 'application/pdf',
        purpose: 'textbook_file',
      }),
    });
    assert.equal(sessionRes.status, 200);
    incompleteSessionUploadId = sessionRes.json.uploadId;
    createdUploadIds.push(incompleteSessionUploadId);
  });

  after(async () => {
    for (const id of createdUploadIds) {
      await apiRequest('teacher1', `/api/uploads/${id}`, { method: 'DELETE' }).catch(() => {});
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('extractUploadIdFromFileRef parses canonical and full URLs safely', () => {
    const id = '123e4567-e89b-12d3-a456-426614174000';
    assert.equal(extractUploadIdFromFileRef(`/api/uploads/files/${id}`), id);
    assert.equal(extractUploadIdFromFileRef(`https://example.com/api/uploads/files/${id}?v=1`), id);
    assert.equal(extractUploadIdFromFileRef(`/other/path?next=/api/uploads/files/${id}`), null);
    assert.equal(extractUploadIdFromFileRef('not-a-url'), null);
  });

  it('getCompletedUploadFile enforces requesterUid when allowCrossUser is false', async () => {
    const deniedNoUid = await getCompletedUploadFile(aiExtractionUploadId, undefined, false);
    assert.equal(deniedNoUid, null);

    const deniedWrongUid = await getCompletedUploadFile(aiExtractionUploadId, 'student-1', false);
    assert.equal(deniedWrongUid, null);

    const allowedOwner = await getCompletedUploadFile(aiExtractionUploadId, 'teacher-1', false);
    assert.ok(allowedOwner);
    assert.equal(allowedOwner.uploadId, aiExtractionUploadId);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await apiRequest(null, `/api/uploads/files/${publishedBookUploadId}`);
    assert.equal(res.status, 401);
  });

  it('denies student downloading an incomplete draft upload session with 403 and no details', async () => {
    const res = await apiRequest('student1', `/api/uploads/files/${incompleteSessionUploadId}`);
    assert.equal(res.status, 403);
    assert.equal(res.text.includes('incomplete-draft.pdf'), false);
    assert.equal(res.text.includes('teacher-1'), false);
  });

  it('denies student downloading an unpublished draft textbook with 403', async () => {
    const res = await apiRequest('student1', `/api/uploads/files/${draftBookUploadId}`);
    assert.equal(res.status, 403);
    assert.equal(res.text.includes('math-draft.pdf'), false);
  });

  it('denies student downloading an unlinked textbook_file with 403', async () => {
    const res = await apiRequest('student1', `/api/uploads/files/${unlinkedTextbookUploadId}`);
    assert.equal(res.status, 403);
  });

  it('denies student downloading ai_extraction and curriculum_pdf files with 403', async () => {
    const aiRes = await apiRequest('student1', `/api/uploads/files/${aiExtractionUploadId}`);
    assert.equal(aiRes.status, 403);
    assert.equal(aiRes.text.includes('secret-ai.pdf'), false);

    const currRes = await apiRequest('student1', `/api/uploads/files/${curriculumPdfUploadId}`);
    assert.equal(currRes.status, 403);
    assert.equal(currRes.text.includes('secret-curr.pdf'), false);
  });

  it('ignores client-supplied isAdmin or ownerUid parameters', async () => {
    const res = await apiRequest(
      'student1',
      `/api/uploads/files/${aiExtractionUploadId}?isAdmin=true&ownerUid=teacher-1`,
      {
        headers: {
          'x-owner-uid': 'teacher-1',
          'x-is-admin': 'true',
        },
      }
    );
    assert.equal(res.status, 403);
  });

  it('allows student downloading a published textbook with 200 and 206 Range', async () => {
    const res = await apiRequest('student1', `/api/uploads/files/${publishedBookUploadId}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('cache-control'), 'private, max-age=3600');
    assert.equal(res.text, SAMPLE_PDF_BYTES.toString('ascii'));

    const rangeRes = await apiRequest('student1', `/api/uploads/files/${publishedBookUploadId}`, {
      headers: { Range: 'bytes=0-7' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.text, '%PDF-1.4');
  });

  it('denies another user downloading a private file of someone else (teacher2 -> teacher1 ai_extraction) with 403', async () => {
    const res = await apiRequest('teacher2', `/api/uploads/files/${aiExtractionUploadId}`);
    assert.equal(res.status, 403);

    const unlinkedRes = await apiRequest('teacher2', `/api/uploads/files/${unlinkedTextbookUploadId}`);
    assert.equal(unlinkedRes.status, 403);
  });

  it('allows owner to download their own private file with Cache-Control: private, no-store', async () => {
    const res = await apiRequest('teacher1', `/api/uploads/files/${aiExtractionUploadId}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  it('allows authorized staff (editor) to view linked draft textbook with private, no-store and admin to access private uploads', async () => {
    const editorRes = await apiRequest('editor1', `/api/uploads/files/${draftBookUploadId}`);
    assert.equal(editorRes.status, 200);
    assert.equal(editorRes.headers.get('cache-control'), 'private, no-store');

    const adminRes = await apiRequest('admin1', `/api/uploads/files/${aiExtractionUploadId}`);
    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.headers.get('cache-control'), 'private, no-store');
  });

  it('returns 404 for nonexistent or invalid uploadId', async () => {
    const missingUuid = crypto.randomUUID();
    const resMissing = await apiRequest('student1', `/api/uploads/files/${missingUuid}`);
    assert.equal(resMissing.status, 404);

    const resInvalid = await apiRequest('admin1', '/api/uploads/files/not-a-valid-uuid');
    assert.equal(resInvalid.status, 404);
  });

  it('fails closed (403) when Firestore verification fails for non-admin callers', async () => {
    failTextbookLookup = true;
    try {
      const studentRes = await apiRequest('student1', `/api/uploads/files/${publishedBookUploadId}`);
      assert.equal(studentRes.status, 403);
    } finally {
      failTextbookLookup = false;
    }

    failRoleLookup = true;
    try {
      const studentRes = await apiRequest('student1', `/api/uploads/files/${publishedBookUploadId}`);
      assert.equal(studentRes.status, 403);
    } finally {
      failRoleLookup = false;
    }
  });

  it('keeps upload init, chunk, complete, and delete routes working normally', async () => {
    const id = await uploadCompletePdf('teacher1', 'textbook_file', 'lifecycle-check.pdf');
    mockTextbooks.set(id, { linked: true, published: true });

    const dlRes = await apiRequest('student1', `/api/uploads/files/${id}`);
    assert.equal(dlRes.status, 200);

    const delRes = await apiRequest('teacher1', `/api/uploads/${id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.success, true);

    const afterDel = await apiRequest('student1', `/api/uploads/files/${id}`);
    assert.equal(afterDel.status, 404);
  });
});

describe('inspectTextbookReferenceWithDb targeted lookup & scale (1,000+ textbooks)', () => {
  const spyStore = createStrictSpyFirestore();
  const pointerCache = new Map<string, BookDocumentPointer>();

  const targetPdfUploadId = crypto.randomUUID();
  const draftPdfUploadId = crypto.randomUUID();
  const chapterRefUploadId = crypto.randomUUID();
  const chapterArrayUploadId = crypto.randomUUID();
  const legacyChapterUploadId = crypto.randomUUID();
  const editionUploadId = crypto.randomUUID();
  const unlinkedUploadId = crypto.randomUUID();

  let server: http.Server;
  let baseUrl = '';
  const createdFiles: string[] = [];

  before(async () => {
    // Seed 1,000 published single-PDF textbooks to simulate large catalog scale
    for (let i = 0; i < 1000; i++) {
      const dummyUuid = crypto.randomUUID();
      spyStore.setDoc('textbooks', `bulk-book-${i}`, {
        status: 'published',
        pdfUrl: `/api/uploads/files/${dummyUuid}`,
        fileUrl: `/api/uploads/files/${dummyUuid}`,
      });
    }

    // Target published single-PDF book
    spyStore.setDoc('textbooks', 'target-published-book', {
      status: 'published',
      pdfUrl: `/api/uploads/files/${targetPdfUploadId}`,
    });

    // Unpublished draft book
    spyStore.setDoc('textbooks', 'target-draft-book', {
      status: 'draft',
      pdfUrl: `/api/uploads/files/${draftPdfUploadId}`,
    });

    // Multi-chapter book indexed via uploadFileRefs/{uploadId}
    spyStore.setDoc('textbooks', 'chapter-ref-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSources: [
        { id: 'ch-1', chapterOrder: 1, pdfUrl: `/api/uploads/files/${chapterRefUploadId}` },
      ],
    });
    spyStore.setDoc('uploadFileRefs', chapterRefUploadId, {
      targetCollection: 'textbooks',
      targetDocId: 'chapter-ref-book',
    });

    // Multi-chapter book indexed via chapterSourceUploadIds scalar array
    spyStore.setDoc('textbooks', 'chapter-array-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSourceUploadIds: [chapterArrayUploadId],
      chapterSources: [
        { id: 'ch-2', chapterOrder: 2, pdfUrl: `/api/uploads/files/${chapterArrayUploadId}` },
      ],
    });

    // Legacy multi-chapter book (ONLY chapterSources, no uploadFileRefs/chapterSourceUploadIds)
    spyStore.setDoc('textbooks', 'legacy-chapter-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSources: [
        { id: 'ch-legacy', chapterOrder: 1, pdfUrl: `/api/uploads/files/${legacyChapterUploadId}` },
      ],
    });

    // Published curriculumBookEditions document
    spyStore.setDoc('curriculumBookEditions', 'edition-published-1', {
      status: 'published',
      pdfFileUrl: `/api/uploads/files/${editionUploadId}`,
    });

    // Mount real router wired directly to inspectTextbookReferenceWithDb + spyStore
    const app = express();
    const router = createUploadsRouter({
      authenticateUser: (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        const actorKey = String(req.headers['x-test-actor'] || '');
        const actor = ACTORS[actorKey];
        if (!actor) return res.status(401).json({ error: 'Unauthorized' });
        req.user = { uid: actor.uid, email: actor.email, email_verified: true };
        next();
      },
      requireRolesMiddleware: (roles: string[]) => (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        const actorKey = String(req.headers['x-test-actor'] || '');
        const actor = ACTORS[actorKey];
        if (!actor || !roles.includes(actor.role)) return res.status(403).json({ error: 'Forbidden' });
        req.userRole = actor.role;
        next();
      },
      resolveUserRole: async (user: any) => {
        const found = Object.values(ACTORS).find((a) => a.uid === user?.uid);
        return found ? found.role : 'student';
      },
      inspectTextbookReference: (uploadId, includeUnpublished) =>
        inspectTextbookReferenceWithDb(spyStore.db, uploadId, includeUnpublished, pointerCache),
    });
    app.use('/api/uploads', router);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Create actual files on disk using known IDs via init -> chunk -> complete is UUID-generated,
    // so let's seed matching ready records? Wait: instead let's test inspectTextbookReferenceWithDb
    // AND bind the router tests via actual uploaded IDs linked into spyStore!
    const uploadAndBind = async (purpose: 'textbook_file' | 'ai_extraction') => {
      const initR = await fetch(`${baseUrl}/api/uploads/init`, {
        method: 'POST',
        headers: { 'x-test-actor': 'teacher1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'perf.pdf',
          totalBytes: SAMPLE_PDF_BYTES.length,
          mimeType: 'application/pdf',
          purpose,
        }),
      });
      const { uploadId } = await initR.json();
      createdFiles.push(uploadId);
      await fetch(`${baseUrl}/api/uploads/${uploadId}/chunk`, {
        method: 'PUT',
        headers: {
          'x-test-actor': 'teacher1',
          'Content-Type': 'application/octet-stream',
          'x-chunk-offset': '0',
        },
        body: SAMPLE_PDF_BYTES,
      });
      await fetch(`${baseUrl}/api/uploads/${uploadId}/complete`, {
        method: 'POST',
        headers: { 'x-test-actor': 'teacher1', 'Content-Type': 'application/json' },
        body: '{}',
      });
      return uploadId as string;
    };

    // Bind real uploaded IDs into spyStore for end-to-end HTTP checks against 1,000+ books
    const httpPublishedId = await uploadAndBind('textbook_file');
    spyStore.setDoc('textbooks', 'http-published-book', {
      status: 'published',
      pdfUrl: `/api/uploads/files/${httpPublishedId}`,
    });
    (globalThis as any).__httpPublishedId = httpPublishedId;

    const httpChapterId = await uploadAndBind('textbook_file');
    spyStore.setDoc('textbooks', 'http-chapter-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSources: [{ id: 'c1', chapterOrder: 1, pdfUrl: `/api/uploads/files/${httpChapterId}` }],
    });
    spyStore.setDoc('uploadFileRefs', httpChapterId, {
      targetCollection: 'textbooks',
      targetDocId: 'http-chapter-book',
    });
    (globalThis as any).__httpChapterId = httpChapterId;

    const httpPrivateId = await uploadAndBind('ai_extraction');
    (globalThis as any).__httpPrivateId = httpPrivateId;

    const httpUnlinkedId = await uploadAndBind('textbook_file');
    (globalThis as any).__httpUnlinkedId = httpUnlinkedId;
  });

  after(async () => {
    for (const id of createdFiles) {
      await fetch(`${baseUrl}/api/uploads/${id}`, {
        method: 'DELETE',
        headers: { 'x-test-actor': 'teacher1' },
      }).catch(() => {});
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('never fetches the full published textbooks collection when downloading a published book (1,000+ books)', async () => {
    pointerCache.clear();
    spyStore.resetStats();

    const t0 = performance.now();
    const res = await inspectTextbookReferenceWithDb(spyStore.db, targetPdfUploadId, false, pointerCache);
    const elapsedMs = performance.now() - t0;

    assert.deepEqual(res, { linked: true, published: true });
    const stats = spyStore.getStats();
    assert.equal(stats.totalDocsReturned, 1, 'Expected only 1 textbook doc fetched out of 1,000+');
    assert.equal(stats.queries.length, 1, 'Expected 1 targeted query (pdfUrl == ...)');
    assert.ok(elapsedMs < 100, `Lookup took too long: ${elapsedMs}ms`);

    // Second request (e.g. Byte-Range) hits Tier 0 live single-doc read with ZERO queries
    spyStore.resetStats();
    const res2 = await inspectTextbookReferenceWithDb(spyStore.db, targetPdfUploadId, false, pointerCache);
    assert.deepEqual(res2, { linked: true, published: true });
    const stats2 = spyStore.getStats();
    assert.equal(stats2.queries.length, 0);
    assert.equal(stats2.docGets.length, 1);
    assert.equal(stats2.totalDocsReturned, 1);
  });

  it('does NOT weaken security with pointer cache: detects live status change published -> draft', async () => {
    // Warm pointer cache for targetPdfUploadId
    const beforeChange = await inspectTextbookReferenceWithDb(spyStore.db, targetPdfUploadId, false, pointerCache);
    assert.deepEqual(beforeChange, { linked: true, published: true });

    // Unpublish the textbook in Firestore
    spyStore.setDoc('textbooks', 'target-published-book', {
      status: 'draft',
      pdfUrl: `/api/uploads/files/${targetPdfUploadId}`,
    });

    spyStore.resetStats();
    const afterUnpublish = await inspectTextbookReferenceWithDb(spyStore.db, targetPdfUploadId, false, pointerCache);
    assert.deepEqual(afterUnpublish, { linked: true, published: false });
    // Stale pointer MUST be evicted (drafts are never cached) and bounded re-check never scans the 1,000 single-PDF books
    assert.equal(pointerCache.has(targetPdfUploadId), false);
    assert.ok(
      spyStore.getStats().totalDocsReturned <= 10,
      `Expected bounded re-check <= 10 docs, got ${spyStore.getStats().totalDocsReturned}`
    );

    // Restore published state
    spyStore.setDoc('textbooks', 'target-published-book', {
      status: 'published',
      pdfUrl: `/api/uploads/files/${targetPdfUploadId}`,
    });
  });

  it('handles unpublished textbook and unlinked file without scanning all single-PDF books', async () => {
    pointerCache.clear();
    spyStore.resetStats();
    const draftRes = await inspectTextbookReferenceWithDb(spyStore.db, draftPdfUploadId, false, pointerCache);
    assert.deepEqual(draftRes, { linked: true, published: false });
    assert.ok(
      spyStore.getStats().totalDocsReturned <= 5,
      `Draft check returned too many docs: ${spyStore.getStats().totalDocsReturned}`
    );

    pointerCache.clear();
    spyStore.resetStats();
    const unlinkedRes = await inspectTextbookReferenceWithDb(spyStore.db, unlinkedUploadId, false, pointerCache);
    assert.deepEqual(unlinkedRes, { linked: false, published: false });
    // Should NOT touch any of the 1,000 bulk single-PDF textbooks (only the 3 multi_chapter_pdf legacy docs if reached)
    assert.ok(
      spyStore.getStats().totalDocsReturned <= 5,
      `Unlinked check scanned too many docs: ${spyStore.getStats().totalDocsReturned}`
    );
  });

  it('resolves chapterSources via uploadFileRefs in O(1), via chapterSourceUploadIds in 1 query, and legacy multi_chapter_pdf without scanning single-PDF books', async () => {
    // 1. uploadFileRefs fast path (0 queries, 2 doc reads)
    pointerCache.clear();
    spyStore.resetStats();
    const refRes = await inspectTextbookReferenceWithDb(spyStore.db, chapterRefUploadId, false, pointerCache);
    assert.deepEqual(refRes, { linked: true, published: true });
    assert.equal(spyStore.getStats().queries.length, 0);
    assert.equal(spyStore.getStats().docGets.length, 2);

    // Tampering protection: if chapterSources removes URL while uploadFileRefs remains stale -> denied!
    spyStore.setDoc('textbooks', 'chapter-ref-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSources: [],
    });
    const staleRes = await inspectTextbookReferenceWithDb(spyStore.db, chapterRefUploadId, false, pointerCache);
    assert.deepEqual(staleRes, { linked: false, published: false });

    // Restore
    spyStore.setDoc('textbooks', 'chapter-ref-book', {
      status: 'published',
      sourceMode: 'multi_chapter_pdf',
      chapterSources: [{ id: 'ch-1', chapterOrder: 1, pdfUrl: `/api/uploads/files/${chapterRefUploadId}` }],
    });

    // 2. chapterSourceUploadIds array-contains path
    pointerCache.clear();
    spyStore.resetStats();
    const arrRes = await inspectTextbookReferenceWithDb(spyStore.db, chapterArrayUploadId, false, pointerCache);
    assert.deepEqual(arrRes, { linked: true, published: true });
    assert.equal(spyStore.getStats().totalDocsReturned, 1);

    // 3. Legacy chapterSources path (never fetches the 1,000 single-PDF books!)
    pointerCache.clear();
    spyStore.resetStats();
    const legacyRes = await inspectTextbookReferenceWithDb(spyStore.db, legacyChapterUploadId, false, pointerCache);
    assert.deepEqual(legacyRes, { linked: true, published: true });
    assert.ok(
      spyStore.getStats().totalDocsReturned <= 4,
      `Expected <= 4 multi_chapter_pdf docs, got ${spyStore.getStats().totalDocsReturned}`
    );

    // Repeat call for legacy chapterSources drops to 1 single doc read (0 queries)
    spyStore.resetStats();
    const legacyResRepeat = await inspectTextbookReferenceWithDb(spyStore.db, legacyChapterUploadId, false, pointerCache);
    assert.deepEqual(legacyResRepeat, { linked: true, published: true });
    assert.equal(spyStore.getStats().queries.length, 0);
    assert.equal(spyStore.getStats().docGets.length, 1);
  });

  it('resolves curriculumBookEditions pdfFileUrl via targeted query', async () => {
    pointerCache.clear();
    spyStore.resetStats();
    const edRes = await inspectTextbookReferenceWithDb(spyStore.db, editionUploadId, false, pointerCache);
    assert.deepEqual(edRes, { linked: true, published: true });
    assert.equal(spyStore.getStats().totalDocsReturned, 1);
  });

  it('executes ZERO textbook queries for private ai_extraction downloads and fails closed on Firestore outage', async () => {
    const httpPublishedId = (globalThis as any).__httpPublishedId as string;
    const httpChapterId = (globalThis as any).__httpChapterId as string;
    const httpPrivateId = (globalThis as any).__httpPrivateId as string;
    const httpUnlinkedId = (globalThis as any).__httpUnlinkedId as string;

    // Student cannot download private ai_extraction and triggers ZERO textbook queries
    pointerCache.clear();
    spyStore.resetStats();
    const privRes = await fetch(`${baseUrl}/api/uploads/files/${httpPrivateId}`, {
      headers: { 'x-test-actor': 'student1' },
    });
    assert.equal(privRes.status, 403);
    assert.equal(spyStore.getStats().totalDocsReturned, 0);

    // Student downloads published chapterSources book among 1,000+ books -> 200
    spyStore.resetStats();
    const chapRes = await fetch(`${baseUrl}/api/uploads/files/${httpChapterId}`, {
      headers: { 'x-test-actor': 'student1' },
    });
    assert.equal(chapRes.status, 200);
    assert.equal(spyStore.getStats().queries.length, 0);
    assert.equal(spyStore.getStats().docGets.length, 2);

    // Student downloads unlinked textbook_file -> 403
    const unlinkedRes = await fetch(`${baseUrl}/api/uploads/files/${httpUnlinkedId}`, {
      headers: { 'x-test-actor': 'student1' },
    });
    assert.equal(unlinkedRes.status, 403);

    // Even with warm cache for published book, Firestore outage MUST fail closed (403)
    const warmRes = await fetch(`${baseUrl}/api/uploads/files/${httpPublishedId}`, {
      headers: { 'x-test-actor': 'student1' },
    });
    assert.equal(warmRes.status, 200);

    spyStore.setFail(true);
    try {
      const outageRes = await fetch(`${baseUrl}/api/uploads/files/${httpPublishedId}`, {
        headers: { 'x-test-actor': 'student1' },
      });
      assert.equal(outageRes.status, 403);
    } finally {
      spyStore.setFail(false);
    }
  });

  it('paginates targeted queries past 10 draft matches and does not stop early on a draft uploadFileRefs target', async () => {
    const sharedUploadId = crypto.randomUUID();
    const canonical = `/api/uploads/files/${sharedUploadId}`;

    // Point uploadFileRefs to a draft textbook while 10 drafts + 1 published textbook share the same uploadId
    for (let i = 0; i < 11; i++) {
      spyStore.setDoc('textbooks', `paged-draft-${i}`, {
        status: 'draft',
        pdfUrl: canonical,
      });
    }
    spyStore.setDoc('textbooks', 'paged-published-final', {
      status: 'published',
      pdfUrl: canonical,
    });
    spyStore.setDoc('uploadFileRefs', sharedUploadId, {
      targetCollection: 'textbooks',
      targetDocId: 'paged-draft-0',
    });

    pointerCache.clear();
    spyStore.resetStats();
    const res = await inspectTextbookReferenceWithDb(spyStore.db, sharedUploadId, false, pointerCache);
    assert.deepEqual(res, { linked: true, published: true });
    assert.deepEqual(pointerCache.get(sharedUploadId), {
      collection: 'textbooks',
      docId: 'paged-published-final',
    });
    assert.ok(spyStore.getStats().queries.length >= 2, 'Expected cursor pagination across >10 matches');

    // Clean up seeded test docs
    for (let i = 0; i < 11; i++) spyStore.deleteDoc('textbooks', `paged-draft-${i}`);
    spyStore.deleteDoc('textbooks', 'paged-published-final');
    spyStore.deleteDoc('uploadFileRefs', sharedUploadId);
  });

  it('resolves curriculumBookEditions via pdfUrl and fileUrl targeted queries', async () => {
    const edPdfUploadId = crypto.randomUUID();
    const edFileUploadId = crypto.randomUUID();

    spyStore.setDoc('curriculumBookEditions', 'edition-pdf-url', {
      status: 'published',
      pdfUrl: `/api/uploads/files/${edPdfUploadId}`,
    });
    spyStore.setDoc('curriculumBookEditions', 'edition-file-url', {
      status: 'published',
      fileUrl: `/api/uploads/files/${edFileUploadId}`,
    });

    pointerCache.clear();
    assert.deepEqual(
      await inspectTextbookReferenceWithDb(spyStore.db, edPdfUploadId, false, pointerCache),
      { linked: true, published: true }
    );
    assert.deepEqual(
      await inspectTextbookReferenceWithDb(spyStore.db, edFileUploadId, false, pointerCache),
      { linked: true, published: true }
    );

    spyStore.deleteDoc('curriculumBookEditions', 'edition-pdf-url');
    spyStore.deleteDoc('curriculumBookEditions', 'edition-file-url');
  });
});
