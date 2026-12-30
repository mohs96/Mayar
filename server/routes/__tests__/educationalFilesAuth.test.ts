import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { createEducationalFilesRouter } from '../educationalFiles';
import type { PlatformAuthenticatedRequest, PlatformRole } from '../../middleware/platformAuth';

const SAMPLE_FILE_ID = '11111111-1111-4111-8111-111111111111';
const SAMPLE_OBJECT_KEY =
  'educational-files/pdf/sb-math/2026-12/33333333-3333-4333-8333-333333333333-lesson-17.pdf';
const MINIMAL_PDF_BASE64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'ascii').toString('base64');

interface MockUserConfig {
  uid: string;
  role: PlatformRole;
  email?: string;
  displayName?: string;
}

function createFakeSupabaseAdmin(options?: {
  presignError?: Error;
  uploadError?: Error;
  onAuditInsert?: (entry: any) => void;
  onRpc?: (fn: string, args: any) => void;
}) {
  const sampleRow = {
    id: SAMPLE_FILE_ID,
    title: 'الفصل الثاني - ص17',
    description: null,
    subject_id: null,
    subject_name: 'الرياضيات (السادس العلمي)',
    chapter_id: null,
    chapter_name: 'الفصل الثاني',
    unit_id: null,
    lesson_id: null,
    lecture_name: null,
    topic: 'القطوع المخروطية',
    source_type: 'textbook',
    source_name: 'المصدر الرسمي',
    original_filename: 'lesson-17.pdf',
    sanitized_filename: 'lesson-17.pdf',
    page_number: 17,
    page_range: null,
    file_category: 'pdf',
    file_extension: '.pdf',
    mime_type: 'application/pdf',
    size_bytes: 1024,
    checksum_sha256: null,
    integrity_verified: true,
    r2_bucket: 'supabase-storage',
    r2_object_key: SAMPLE_OBJECT_KEY,
    r2_etag: 'etag-1',
    visibility: 'published',
    is_private: true,
    public_url: null,
    version: 1,
    uploaded_by_uid: 'other-teacher-uid',
    uploaded_by_supabase_id: null,
    uploader_name: 'معلم',
    uploader_role: 'teacher',
    created_at: '2026-12-30T00:00:00.000Z',
    updated_at: '2026-12-30T00:00:00.000Z',
  };

  return {
    storage: {
      listBuckets: async () => ({
        data: [{ name: 'educational-files' }],
        error: null,
      }),
      createBucket: async () => ({ data: { name: 'educational-files' }, error: null }),
      from: () => ({
        createSignedUploadUrl: async (path: string) => {
          if (options?.presignError) {
            return { data: null, error: { message: options.presignError.message } };
          }
          return {
            data: {
              signedUrl: `https://example.supabase.co/storage/v1/object/upload/sign/educational-files/${path}?token=mock`,
              token: 'mock-upload-token',
              path,
            },
            error: null,
          };
        },
        upload: async () => {
          if (options?.uploadError) {
            return { data: null, error: { message: options.uploadError.message } };
          }
          return { data: { path: SAMPLE_OBJECT_KEY }, error: null };
        },
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://example.supabase.co/storage/v1/object/sign/educational-files/${path}?token=dl` },
          error: null,
        }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    from: (table: string) => {
      if (table === 'educational_file_audit_logs') {
        return {
          insert: async (entry: any) => {
            options?.onAuditInsert?.(entry);
            return { error: null };
          },
        };
      }
      if (table === 'educational_files') {
        return {
          select: () => {
            const chain: any = {
              order: () => chain,
              range: async () => ({ data: [sampleRow], count: 1, error: null }),
              eq: () => chain,
              ilike: () => chain,
              or: () => chain,
              maybeSingle: async () => ({ data: sampleRow, error: null }),
            };
            return chain;
          },
        };
      }
      return {
        select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      };
    },
    rpc: async (fn: string, args: any) => {
      options?.onRpc?.(fn, args);
      if (fn === 'edu_file_update_metadata_with_audit') {
        return { data: { ...sampleRow, ...args.p_patch, version: 2 }, error: null };
      }
      if (fn === 'edu_file_delete_with_audit') {
        return { data: { deleted: true, object_key: SAMPLE_OBJECT_KEY }, error: null };
      }
      return { data: null, error: null };
    },
  } as any;
}

async function startServer(params: {
  user: MockUserConfig | null;
  supabaseAdmin: any;
}) {
  const app = express();
  const router = createEducationalFilesRouter({
    authenticateMiddleware: (req: PlatformAuthenticatedRequest, res, next) => {
      if (!params.user) {
        return res.status(401).json({ error: 'يرجى تسجيل الدخول لإتمام هذه العملية.' });
      }
      req.platformUser = {
        uid: params.user.uid,
        email: params.user.email || `${params.user.uid}@miyar.test`,
        displayName: params.user.displayName || 'Test User',
        role: params.user.role,
        rawRole: params.user.role,
        authProvider: 'firebase',
        supabaseUserId: null,
      };
      return next();
    },
    getSupabaseAdmin: () => params.supabaseAdmin,
    getR2Status: () => ({
      configured: false,
      bucketConfigured: false,
      endpointValid: false,
      signedUrlTtlSeconds: 600,
      missingKeys: [],
      missingEnvNames: [],
    }),
    isFeatureEnabled: () => true,
    isPreviewsEnabled: () => true,
  });

  app.use('/api/educational-files', router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function decodeUploadTokenPayload(uploadToken: string): Record<string, any> {
  const part = uploadToken.split('.')[0];
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

describe('educationalFiles upload authorization & error mapping', () => {
  it('returns 401 for unauthenticated requests to presign-upload and upload-direct', async () => {
    const srv = await startServer({ user: null, supabaseAdmin: createFakeSupabaseAdmin() });
    try {
      const r1 = await fetch(`${srv.baseUrl}/api/educational-files/presign-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: 'a.pdf', mimeType: 'application/pdf', totalBytes: 100 }),
      });
      assert.equal(r1.status, 401);

      const r2 = await fetch(`${srv.baseUrl}/api/educational-files/upload-direct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'a.pdf',
          mimeType: 'application/pdf',
          contentBase64: MINIMAL_PDF_BASE64,
        }),
      });
      assert.equal(r2.status, 401);
    } finally {
      await srv.close();
    }
  });

  it('denies non-staff roles (student, parent, supervisor, editor) with 403 on presign-upload', async () => {
    for (const role of ['student', 'parent', 'supervisor', 'editor'] as PlatformRole[]) {
      const srv = await startServer({
        user: { uid: `u-${role}`, role },
        supabaseAdmin: createFakeSupabaseAdmin(),
      });
      try {
        const res = await fetch(`${srv.baseUrl}/api/educational-files/presign-upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'lesson.pdf',
            mimeType: 'application/pdf',
            totalBytes: 1024,
            storageProvider: 'supabase',
          }),
        });
        assert.equal(res.status, 403, `Expected 403 for role=${role}`);
      } finally {
        await srv.close();
      }
    }
  });

  it('authorizes Platform Admin (super_admin) on presign-upload and encodes ownerRole="admin" for DB CHECK compatibility', async () => {
    const srv = await startServer({
      user: { uid: 'mohsen-super-admin', role: 'super_admin', displayName: 'إدارة المنصة' },
      supabaseAdmin: createFakeSupabaseAdmin(),
    });
    try {
      const res = await fetch(`${srv.baseUrl}/api/educational-files/presign-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'الفصل الثاني - ص17.pdf',
          mimeType: 'application/pdf',
          totalBytes: 2048,
          storageProvider: 'supabase',
        }),
      });
      assert.equal(res.status, 200);
      const data: any = await res.json();
      assert.ok(data.uploadUrl);
      assert.ok(data.uploadToken);
      assert.equal(data.storageProvider, 'supabase');
      const tokenPayload = decodeUploadTokenPayload(data.uploadToken);
      assert.equal(tokenPayload.ownerRole, 'admin');
      assert.equal(tokenPayload.ownerUid, 'mohsen-super-admin');
    } finally {
      await srv.close();
    }
  });

  it('authorizes admin and teacher roles on presign-upload', async () => {
    for (const role of ['admin', 'teacher'] as const) {
      const srv = await startServer({
        user: { uid: `u-${role}`, role },
        supabaseAdmin: createFakeSupabaseAdmin(),
      });
      try {
        const res = await fetch(`${srv.baseUrl}/api/educational-files/presign-upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'lesson.pdf',
            mimeType: 'application/pdf',
            totalBytes: 1024,
            storageProvider: 'supabase',
          }),
        });
        assert.equal(res.status, 200, `Expected 200 for role=${role}`);
        const data: any = await res.json();
        const tokenPayload = decodeUploadTokenPayload(data.uploadToken);
        assert.equal(tokenPayload.ownerRole, role);
      } finally {
        await srv.close();
      }
    }
  });

  it('grants super_admin full edit/delete/signed-url access and writes DB-compatible actor_role="admin"', async () => {
    const audits: any[] = [];
    const rpcs: Array<{ fn: string; args: any }> = [];
    const srv = await startServer({
      user: { uid: 'mohsen-super-admin', role: 'super_admin' },
      supabaseAdmin: createFakeSupabaseAdmin({
        onAuditInsert: (entry) => audits.push(entry),
        onRpc: (fn, args) => rpcs.push({ fn, args }),
      }),
    });
    try {
      const listRes = await fetch(`${srv.baseUrl}/api/educational-files`);
      assert.equal(listRes.status, 200);
      const listData: any = await listRes.json();
      assert.equal(listData.files[0].canEdit, true);
      assert.equal(listData.files[0].canDelete, true);

      const signRes = await fetch(`${srv.baseUrl}/api/educational-files/${SAMPLE_FILE_ID}/signed-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'inline' }),
      });
      assert.equal(signRes.status, 200);
      assert.equal(audits[0]?.actor_role, 'admin');

      const patchRes = await fetch(`${srv.baseUrl}/api/educational-files/${SAMPLE_FILE_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'عنوان محدّث' }),
      });
      assert.equal(patchRes.status, 200);
      assert.equal(rpcs.find((r) => r.fn === 'edu_file_update_metadata_with_audit')?.args.p_actor_role, 'admin');

      const delRes = await fetch(`${srv.baseUrl}/api/educational-files/${SAMPLE_FILE_ID}`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
      assert.equal(rpcs.find((r) => r.fn === 'edu_file_delete_with_audit')?.args.p_actor_role, 'admin');
    } finally {
      await srv.close();
    }
  });

  it('returns 503 SUPABASE_NOT_CONFIGURED (not 403) when Supabase admin client is missing', async () => {
    const srv = await startServer({
      user: { uid: 'mohsen-super-admin', role: 'super_admin' },
      supabaseAdmin: null,
    });
    try {
      const res = await fetch(`${srv.baseUrl}/api/educational-files/presign-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'lesson.pdf',
          mimeType: 'application/pdf',
          totalBytes: 1024,
          storageProvider: 'supabase',
        }),
      });
      assert.equal(res.status, 503);
      const data: any = await res.json();
      assert.equal(data.code, 'SUPABASE_NOT_CONFIGURED');
      assert.ok(data.detail);
      assert.ok(!String(data.error).includes('غير مصرح لك برفع الملفات'));
    } finally {
      await srv.close();
    }
  });

  it('returns 502 SUPABASE_PRESIGN_ERROR / SUPABASE_UPLOAD_ERROR (not 403) on upstream storage failure', async () => {
    const srvPresign = await startServer({
      user: { uid: 'mohsen-super-admin', role: 'super_admin' },
      supabaseAdmin: createFakeSupabaseAdmin({
        presignError: new Error('new row violates row-level security policy'),
      }),
    });
    try {
      const res = await fetch(`${srvPresign.baseUrl}/api/educational-files/presign-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'lesson.pdf',
          mimeType: 'application/pdf',
          totalBytes: 1024,
          storageProvider: 'supabase',
        }),
      });
      assert.equal(res.status, 502);
      const data: any = await res.json();
      assert.equal(data.code, 'SUPABASE_PRESIGN_ERROR');
      assert.ok(String(data.detail).includes('row-level security'));
      assert.ok(!String(data.error).includes('غير مصرح لك برفع الملفات'));
    } finally {
      await srvPresign.close();
    }

    const srvDirect = await startServer({
      user: { uid: 'mohsen-super-admin', role: 'super_admin' },
      supabaseAdmin: createFakeSupabaseAdmin({
        uploadError: new Error('Bucket not found'),
      }),
    });
    try {
      const res = await fetch(`${srvDirect.baseUrl}/api/educational-files/upload-direct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: 'lesson.pdf',
          mimeType: 'application/pdf',
          contentBase64: MINIMAL_PDF_BASE64,
        }),
      });
      assert.equal(res.status, 502);
      const data: any = await res.json();
      assert.equal(data.code, 'SUPABASE_UPLOAD_ERROR');
      assert.ok(String(data.detail).includes('Bucket not found'));
      assert.ok(!String(data.error).includes('غير مصرح لك برفع الملفات'));
    } finally {
      await srvDirect.close();
    }
  });
});
