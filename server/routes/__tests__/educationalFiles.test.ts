import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express, { NextFunction, Response } from 'express';
import {
  isCanonicalMimeForRecord,
  isValidR2ObjectKey,
  SAFE_UUID_RE,
  validateDeclaredFile,
} from '../../lib/fileValidator';
import { createPresignedR2DownloadUrl } from '../../lib/r2Storage';
import { PlatformAuthenticatedRequest } from '../../middleware/platformAuth';
import { retrieveUnifiedCurriculumRag } from '../../services/aiEngine/ragRetriever';
import {
  buildSafeAuditMetadata,
  createEducationalFilesRouter,
  isEducationalFilesEnabled,
  isStudentPreviewsEnabled,
  sanitizePublicFileRow,
  validateStoredFileForSignedUrl,
} from '../educationalFiles';

type RoleName = 'student' | 'teacher' | 'admin';

interface MockActor {
  uid: string;
  role: RoleName;
  email: string;
  displayName: string;
  supabaseUserId: string | null;
}

const ACTORS: Record<string, MockActor> = {
  student1: {
    uid: 'student-uid-1',
    role: 'student',
    email: 'student1@example.test',
    displayName: 'Student One',
    supabaseUserId: null,
  },
  teacherA: {
    uid: 'teacher-uid-a',
    role: 'teacher',
    email: 'teachera@example.test',
    displayName: 'Teacher A',
    supabaseUserId: null,
  },
  teacherEmptyName: {
    uid: 'teacher-uid-empty',
    role: 'teacher',
    email: 'teacherempty@example.test',
    displayName: '   \t\r\n  ',
    supabaseUserId: null,
  },
  teacherB: {
    uid: 'teacher-uid-b',
    role: 'teacher',
    email: 'teacherb@example.test',
    displayName: 'Teacher B',
    supabaseUserId: null,
  },
  admin1: {
    uid: 'admin-uid-1',
    role: 'admin',
    email: 'admin1@example.test',
    displayName: 'Admin One',
    supabaseUserId: null,
  },
};

const TEST_BUCKET = 'miyar-private-test-bucket';
const VALID_PDF_ID = '11111111-1111-4111-8111-111111111111';
const PUBLISHED_PDF_ID = '22222222-2222-4222-8222-222222222222';
const VALID_OBJECT_KEY =
  'educational-files/pdf/math-g6/2026-12/33333333-3333-4333-8333-333333333333-lesson-1.pdf';
const NEW_UPLOAD_OBJECT_KEY =
  'educational-files/pdf/math-g6/2026-12/44444444-4444-4444-8444-444444444444-replaced.pdf';
const SAMPLE_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  'ascii'
);
const SAMPLE_SHA256 = crypto.createHash('sha256').update(SAMPLE_PDF_BYTES).digest('hex');

const FORBIDDEN_RESPONSE_KEYS = [
  'r2_bucket',
  'r2_object_key',
  'r2_etag',
  'uploaded_by_supabase_id',
  'updated_by_uid',
  'preview_object_prefix',
  'previous_object_key',
] as const;

const EXPECTED_CREATE_RPC_KEYS = [
  'p_title',
  'p_description',
  'p_subject_id',
  'p_subject_name',
  'p_chapter_id',
  'p_chapter_name',
  'p_unit_id',
  'p_lesson_id',
  'p_lecture_name',
  'p_topic',
  'p_source_type',
  'p_source_name',
  'p_original_filename',
  'p_sanitized_filename',
  'p_page_number',
  'p_page_range',
  'p_file_category',
  'p_file_extension',
  'p_mime_type',
  'p_size_bytes',
  'p_checksum_sha256',
  'p_integrity_verified',
  'p_r2_bucket',
  'p_r2_object_key',
  'p_r2_etag',
  'p_visibility',
  'p_actor_uid',
  'p_actor_role',
  'p_uploader_name',
  'p_uploaded_by_supabase_id',
  'p_audit_metadata',
].sort();

const EXPECTED_REPLACE_RPC_KEYS = [
  'p_file_id',
  'p_expected_version',
  'p_title',
  'p_description',
  'p_subject_id',
  'p_subject_name',
  'p_chapter_id',
  'p_chapter_name',
  'p_unit_id',
  'p_lesson_id',
  'p_lecture_name',
  'p_topic',
  'p_source_type',
  'p_source_name',
  'p_original_filename',
  'p_sanitized_filename',
  'p_page_number',
  'p_page_range',
  'p_file_category',
  'p_file_extension',
  'p_mime_type',
  'p_size_bytes',
  'p_checksum_sha256',
  'p_integrity_verified',
  'p_r2_bucket',
  'p_r2_object_key',
  'p_r2_etag',
  'p_visibility',
  'p_actor_uid',
  'p_actor_role',
  'p_audit_metadata',
].sort();

const EXPECTED_UPDATE_RPC_KEYS = [
  'p_file_id',
  'p_patch',
  'p_actor_uid',
  'p_actor_role',
  'p_expected_version',
  'p_audit_metadata',
].sort();

const EXPECTED_DELETE_RPC_KEYS = [
  'p_file_id',
  'p_actor_uid',
  'p_actor_role',
  'p_expected_version',
  'p_audit_metadata',
].sort();

function makeValidStoredRow(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    id: VALID_PDF_ID,
    title: 'ملزمة الفصل الأول',
    description: 'شرح منهجي',
    subject_id: 'math',
    subject_name: 'الرياضيات',
    chapter_id: 'ch-1',
    chapter_name: 'الأعداد المركبة',
    unit_id: null,
    lesson_id: null,
    lecture_name: 'المحاضرة 1',
    topic: 'مقدمة',
    source_type: 'teacher_notes',
    source_name: 'الأستاذ أ',
    original_filename: 'lesson-1.pdf',
    sanitized_filename: 'lesson-1.pdf',
    page_number: 1,
    page_range: '1-10',
    file_category: 'pdf',
    file_extension: '.pdf',
    mime_type: 'application/pdf',
    size_bytes: SAMPLE_PDF_BYTES.length,
    checksum_sha256: SAMPLE_SHA256,
    integrity_verified: true,
    storage_provider: 'cloudflare_r2',
    r2_bucket: TEST_BUCKET,
    r2_object_key: VALID_OBJECT_KEY,
    r2_etag: 'mock-etag-123',
    is_private: true,
    visibility: 'private',
    version: 1,
    replaced_at: null,
    uploaded_by_uid: ACTORS.teacherA.uid,
    uploaded_by_supabase_id: '55555555-5555-4555-8555-555555555555',
    uploader_name: ACTORS.teacherA.displayName,
    uploader_role: 'teacher',
    updated_by_uid: ACTORS.teacherA.uid,
    preview_status: 'pending',
    preview_page_count: null,
    preview_version: null,
    preview_object_prefix: null,
    preview_generated_at: null,
    preview_error_code: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function assertNoForbiddenKeysDeep(value: unknown, context: string): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoForbiddenKeysDeep(item, `${context}[${idx}]`));
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of FORBIDDEN_RESPONSE_KEYS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(obj, key),
      false,
      `Forbidden key "${key}" leaked in ${context}`
    );
  }
  for (const [k, v] of Object.entries(obj)) {
    assertNoForbiddenKeysDeep(v, `${context}.${k}`);
  }
}

interface RpcCallRecord {
  name: string;
  args: Record<string, any>;
}

interface MockDbState {
  rowsById: Map<string, Record<string, any>>;
  listError: any;
  auditError: any;
  rpcError: any;
  rpcCalls: RpcCallRecord[];
  auditEntries: Array<Record<string, any>>;
  callSequence: string[];
  directTableWrites: string[];
}

function createMockSupabase(state: MockDbState) {
  return {
    async rpc(fnName: string, args: Record<string, any>) {
      state.callSequence.push(`rpc:${fnName}`);
      state.rpcCalls.push({ name: fnName, args: { ...args } });

      if (state.rpcError) {
        return { data: null, error: state.rpcError };
      }

      if (fnName === 'edu_file_create_with_audit') {
        const inserted = makeValidStoredRow({
          id: '66666666-6666-4666-8666-666666666666',
          title: args.p_title,
          description: args.p_description,
          subject_id: args.p_subject_id,
          subject_name: args.p_subject_name,
          chapter_id: args.p_chapter_id,
          chapter_name: args.p_chapter_name,
          unit_id: args.p_unit_id,
          lesson_id: args.p_lesson_id,
          lecture_name: args.p_lecture_name,
          topic: args.p_topic,
          source_type: args.p_source_type,
          source_name: args.p_source_name,
          original_filename: args.p_original_filename,
          sanitized_filename: args.p_sanitized_filename,
          page_number: args.p_page_number,
          page_range: args.p_page_range,
          file_category: args.p_file_category,
          file_extension: args.p_file_extension,
          mime_type: args.p_mime_type,
          size_bytes: args.p_size_bytes,
          checksum_sha256: args.p_checksum_sha256,
          integrity_verified: args.p_integrity_verified,
          r2_bucket: args.p_r2_bucket,
          r2_object_key: args.p_r2_object_key,
          r2_etag: args.p_r2_etag,
          visibility: args.p_visibility,
          version: 1,
          uploaded_by_uid: args.p_actor_uid,
          uploader_name: args.p_uploader_name,
          uploader_role: args.p_actor_role,
          updated_by_uid: args.p_actor_uid,
          preview_status: args.p_file_category === 'docx' ? 'unsupported' : 'pending',
        });
        state.rowsById.set(inserted.id, inserted);
        state.auditEntries.push({
          file_id: inserted.id,
          file_version: 1,
          action: 'UPLOAD',
          actor_uid: args.p_actor_uid,
          actor_role: args.p_actor_role,
          new_object_key: args.p_r2_object_key,
          metadata: args.p_audit_metadata,
        });
        // Intentionally include forbidden keys in raw RPC output to verify Express strips them.
        return { data: { ...inserted, preview_object_prefix: 'educational-file-previews/leak/' }, error: null };
      }

      if (fnName === 'edu_file_replace_with_audit') {
        const existing = state.rowsById.get(args.p_file_id);
        if (!existing) {
          return { data: null, error: { code: 'P0002', message: 'EDU_FILE_NOT_FOUND' } };
        }
        if (args.p_actor_role === 'teacher' && existing.uploaded_by_uid !== args.p_actor_uid) {
          return { data: null, error: { code: '42501', message: 'EDU_FILE_FORBIDDEN' } };
        }
        if (existing.version !== args.p_expected_version) {
          return { data: null, error: { code: '40001', message: 'EDU_FILE_VERSION_CONFLICT' } };
        }
        if (!args.p_r2_object_key || args.p_r2_object_key === existing.r2_object_key) {
          return {
            data: null,
            error: { code: '22023', message: 'EDU_FILE_REPLACE_REQUIRES_NEW_OBJECT_KEY' },
          };
        }
        const prevKey = existing.r2_object_key;
        const updated: Record<string, any> = {
          ...existing,
          title: args.p_title,
          description: args.p_description,
          subject_id: args.p_subject_id,
          subject_name: args.p_subject_name,
          chapter_id: args.p_chapter_id,
          chapter_name: args.p_chapter_name,
          unit_id: args.p_unit_id,
          lesson_id: args.p_lesson_id,
          lecture_name: args.p_lecture_name,
          topic: args.p_topic,
          source_type: args.p_source_type,
          source_name: args.p_source_name,
          original_filename: args.p_original_filename,
          sanitized_filename: args.p_sanitized_filename,
          page_number: args.p_page_number,
          page_range: args.p_page_range,
          file_category: args.p_file_category,
          file_extension: args.p_file_extension,
          mime_type: args.p_mime_type,
          size_bytes: args.p_size_bytes,
          checksum_sha256: args.p_checksum_sha256,
          integrity_verified: true,
          r2_bucket: args.p_r2_bucket,
          r2_object_key: args.p_r2_object_key,
          r2_etag: args.p_r2_etag,
          visibility: args.p_visibility,
          version: existing.version + 1,
          replaced_at: '2026-12-19T10:00:00.000Z',
          updated_by_uid: args.p_actor_uid,
          preview_status: args.p_file_category === 'docx' ? 'unsupported' : 'pending',
          preview_version: null,
          preview_page_count: null,
          preview_object_prefix: null,
          preview_generated_at: null,
          preview_error_code: null,
        };
        state.rowsById.set(args.p_file_id, updated);
        state.auditEntries.push({
          file_id: updated.id,
          file_version: updated.version,
          action: 'REPLACE',
          actor_uid: args.p_actor_uid,
          actor_role: args.p_actor_role,
          previous_object_key: prevKey,
          new_object_key: updated.r2_object_key,
          metadata: args.p_audit_metadata,
        });
        return {
          data: {
            file: { ...updated, previous_object_key: prevKey, preview_object_prefix: 'educational-file-previews/leak/' },
            previous_object_key: prevKey,
          },
          error: null,
        };
      }

      if (fnName === 'edu_file_update_metadata_with_audit') {
        const existing = state.rowsById.get(args.p_file_id);
        if (!existing) {
          return { data: null, error: { code: 'P0002', message: 'EDU_FILE_NOT_FOUND' } };
        }
        if (args.p_actor_role === 'teacher' && existing.uploaded_by_uid !== args.p_actor_uid) {
          return { data: null, error: { code: '42501', message: 'EDU_FILE_FORBIDDEN' } };
        }
        if (args.p_expected_version !== null && args.p_expected_version < 1) {
          return { data: null, error: { code: '22023', message: 'EDU_FILE_INVALID_EXPECTED_VERSION' } };
        }
        if (args.p_expected_version !== null && existing.version !== args.p_expected_version) {
          return { data: null, error: { code: '40001', message: 'EDU_FILE_VERSION_CONFLICT' } };
        }
        if (!args.p_patch || Object.keys(args.p_patch).length === 0) {
          return { data: null, error: { code: '22023', message: 'EDU_FILE_EMPTY_PATCH' } };
        }
        if ('updated_by_uid' in args.p_patch) {
          return {
            data: null,
            error: { code: '22023', message: 'EDU_FILE_FORBIDDEN_PATCH_FIELD: updated_by_uid' },
          };
        }
        const updated: Record<string, any> = {
          ...existing,
          ...args.p_patch,
          updated_by_uid: args.p_actor_uid,
        };
        state.rowsById.set(args.p_file_id, updated);
        state.auditEntries.push({
          file_id: updated.id,
          file_version: updated.version,
          action: 'UPDATE_METADATA',
          actor_uid: args.p_actor_uid,
          actor_role: args.p_actor_role,
          metadata: { updatedFields: Object.keys(args.p_patch).sort() },
        });
        return { data: { ...updated, previous_object_key: 'should-be-stripped' }, error: null };
      }

      if (fnName === 'edu_file_delete_with_audit') {
        const existing = state.rowsById.get(args.p_file_id);
        if (!existing) {
          return { data: null, error: { code: 'P0002', message: 'EDU_FILE_NOT_FOUND' } };
        }
        if (args.p_actor_role === 'teacher' && existing.uploaded_by_uid !== args.p_actor_uid) {
          return { data: null, error: { code: '42501', message: 'EDU_FILE_FORBIDDEN' } };
        }
        if (args.p_expected_version !== null && args.p_expected_version < 1) {
          return { data: null, error: { code: '22023', message: 'EDU_FILE_INVALID_EXPECTED_VERSION' } };
        }
        if (args.p_expected_version !== null && existing.version !== args.p_expected_version) {
          return { data: null, error: { code: '40001', message: 'EDU_FILE_VERSION_CONFLICT' } };
        }
        state.rowsById.delete(args.p_file_id);
        state.auditEntries.push({
          file_id: existing.id,
          file_version: existing.version,
          action: 'DELETE',
          actor_uid: args.p_actor_uid,
          actor_role: args.p_actor_role,
          previous_object_key: existing.r2_object_key,
          metadata: args.p_audit_metadata,
        });
        return {
          data: {
            deleted: true,
            id: existing.id,
            previous_version: existing.version,
            previous_object_key: existing.r2_object_key,
          },
          error: null,
        };
      }

      throw new Error(`Unexpected mocked RPC: ${fnName}`);
    },

    from(table: string) {
      if (table === 'educational_file_audit_logs') {
        return {
          async insert(entry: Record<string, any>) {
            state.callSequence.push(`audit:${entry.action}`);
            if (state.auditError) {
              return { error: state.auditError };
            }
            state.auditEntries.push(entry);
            return { error: null };
          },
        };
      }

      if (table === 'educational_files') {
        return {
          select(_cols?: string, opts?: { head?: boolean }) {
            const filters: Array<{ field: string; value: any }> = [];
            const builder: any = {
              eq(field: string, value: any) {
                filters.push({ field, value });
                return builder;
              },
              order() {
                return builder;
              },
              range() {
                return builder;
              },
              ilike() {
                return builder;
              },
              or() {
                return builder;
              },
              limit() {
                return builder;
              },
              async maybeSingle() {
                if (state.listError) return { data: null, error: state.listError };
                const idFilter = filters.find((f) => f.field === 'id');
                if (idFilter) {
                  const row = state.rowsById.get(idFilter.value) || null;
                  return { data: row ? { ...row } : null, error: null };
                }
                return { data: null, error: null };
              },
              then(resolve: any, reject: any) {
                if (opts?.head) {
                  return Promise.resolve({
                    data: null,
                    count: state.rowsById.size,
                    error: state.listError || null,
                  }).then(resolve, reject);
                }
                if (state.listError) {
                  return Promise.resolve({ data: null, count: null, error: state.listError }).then(
                    resolve,
                    reject
                  );
                }
                let rows = Array.from(state.rowsById.values());
                for (const f of filters) {
                  rows = rows.filter((r) => r[f.field] === f.value);
                }
                return Promise.resolve({
                  data: rows.map((r) => ({ ...r })),
                  count: rows.length,
                  error: null,
                }).then(resolve, reject);
              },
            };
            return builder;
          },
          insert() {
            state.directTableWrites.push('educational_files.insert');
            throw new Error('FORBIDDEN_DIRECT_WRITE: educational_files.insert');
          },
          update() {
            state.directTableWrites.push('educational_files.update');
            throw new Error('FORBIDDEN_DIRECT_WRITE: educational_files.update');
          },
          delete() {
            state.directTableWrites.push('educational_files.delete');
            throw new Error('FORBIDDEN_DIRECT_WRITE: educational_files.delete');
          },
        };
      }

      throw new Error(`Unexpected mocked table: ${table}`);
    },
  };
}

describe('Phase E2.2 Hardened Educational Files Backend Integration (mocked Supabase/R2)', () => {
  let server: http.Server;
  let baseUrl = '';
  let featureEnabled = true;
  let previewsEnabled = false;
  let signedUrlCalls: Array<Record<string, any>> = [];
  let uploadedR2Keys: string[] = [];
  let deletedR2Keys: string[] = [];
  let uploadOverrideKey: string | null = null;
  let deleteR2Error: Error | null = null;

  const dbState: MockDbState = {
    rowsById: new Map(),
    listError: null,
    auditError: null,
    rpcError: null,
    rpcCalls: [],
    auditEntries: [],
    callSequence: [],
    directTableWrites: [],
  };

  function resetState() {
    featureEnabled = true;
    previewsEnabled = false;
    signedUrlCalls = [];
    uploadedR2Keys = [];
    deletedR2Keys = [];
    uploadOverrideKey = null;
    deleteR2Error = null;
    dbState.rowsById.clear();
    dbState.rowsById.set(VALID_PDF_ID, makeValidStoredRow({ visibility: 'private' }));
    dbState.rowsById.set(
      PUBLISHED_PDF_ID,
      makeValidStoredRow({ id: PUBLISHED_PDF_ID, visibility: 'published' })
    );
    dbState.listError = null;
    dbState.auditError = null;
    dbState.rpcError = null;
    dbState.rpcCalls = [];
    dbState.auditEntries = [];
    dbState.callSequence = [];
    dbState.directTableWrites = [];
  }

  async function apiRequest(
    actorKey: keyof typeof ACTORS | null,
    routePath: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: any;
    } = {}
  ) {
    const headers: Record<string, string> = { ...(options.headers || {}) };
    if (actorKey) {
      headers['x-test-actor'] = actorKey;
    }
    let body = options.body;
    if (body && !Buffer.isBuffer(body) && typeof body === 'object') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const res = await fetch(`${baseUrl}/api/educational-files${routePath}`, {
      method: options.method || 'GET',
      headers,
      body,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, text, json };
  }

  async function runChunkedUpload(
    actorKey: keyof typeof ACTORS,
    extraInitBody: Record<string, any> = {},
    extraCompleteBody: Record<string, any> = {}
  ) {
    const initRes = await apiRequest(actorKey, '/uploads/init', {
      method: 'POST',
      body: {
        fileName: 'lecture-sample.pdf',
        mimeType: 'application/pdf',
        totalBytes: SAMPLE_PDF_BYTES.length,
        title: 'محاضرة اختبارية',
        subjectName: 'الرياضيات',
        visibility: 'private',
        ...extraInitBody,
      },
    });
    if (initRes.status !== 200) {
      return { initRes, completeRes: initRes, uploadId: '' };
    }
    const uploadId = initRes.json.uploadId as string;

    const chunkRes = await apiRequest(actorKey, `/uploads/${uploadId}/chunk`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-chunk-offset': '0',
      },
      body: SAMPLE_PDF_BYTES,
    });
    assert.equal(chunkRes.status, 200, `upload chunk failed: ${chunkRes.text}`);

    const completeRes = await apiRequest(actorKey, `/uploads/${uploadId}/complete`, {
      method: 'POST',
      body: { expectedSha256: SAMPLE_SHA256, ...extraCompleteBody },
    });
    return { initRes, uploadId, completeRes };
  }

  before(async () => {
    resetState();
    const app = express();
    const router = createEducationalFilesRouter({
      authenticateMiddleware: (req: PlatformAuthenticatedRequest, res: Response, next: NextFunction) => {
        const actorKey = String(req.headers['x-test-actor'] || '');
        const actor = ACTORS[actorKey];
        if (!actor) {
          return res.status(401).json({ error: 'Authentication required' });
        }
        req.platformUser = {
          uid: actor.uid,
          email: actor.email,
          displayName: actor.displayName,
          role: actor.role,
          rawRole: actor.role,
          authProvider: 'firebase',
          supabaseUserId: actor.supabaseUserId,
        };
        return next();
      },
      getSupabaseAdmin: () => createMockSupabase(dbState) as any,
      getR2Status: () => ({
        configured: true,
        bucketConfigured: true,
        endpointValid: true,
        signedUrlTtlSeconds: 300,
        missingKeys: [],
      }),
      getR2Bucket: () => TEST_BUCKET,
      uploadToR2: async (params) => {
        const key = uploadOverrideKey || params.objectKey;
        dbState.callSequence.push(`r2:upload:${key}`);
        uploadedR2Keys.push(key);
        return {
          bucket: TEST_BUCKET,
          objectKey: key,
          etag: 'mock-upload-etag',
        };
      },
      deleteFromR2: async (objectKey) => {
        dbState.callSequence.push(`r2:delete:${objectKey}`);
        deletedR2Keys.push(objectKey);
        if (deleteR2Error) {
          throw deleteR2Error;
        }
      },
      createSignedUrl: async (params) => {
        dbState.callSequence.push('createSignedUrl');
        signedUrlCalls.push(params);
        return {
          url: 'https://r2.example.test/signed-mock-url',
          expiresInSeconds: 300,
          expiresAt: '2026-12-19T12:00:00.000Z',
        };
      },
      isFeatureEnabled: () => featureEnabled,
      isPreviewsEnabled: () => previewsEnabled,
    });
    app.use('/api/educational-files', router);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('defaults feature flags to disabled when env vars are unset or false', () => {
    const prevEnabled = process.env.EDUCATIONAL_FILES_ENABLED;
    const prevPreviews = process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED;
    try {
      delete process.env.EDUCATIONAL_FILES_ENABLED;
      delete process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED;
      assert.equal(isEducationalFilesEnabled(), false);
      assert.equal(isStudentPreviewsEnabled(), false);

      process.env.EDUCATIONAL_FILES_ENABLED = 'false';
      process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED = '0';
      assert.equal(isEducationalFilesEnabled(), false);
      assert.equal(isStudentPreviewsEnabled(), false);

      process.env.EDUCATIONAL_FILES_ENABLED = 'true';
      process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED = 'true';
      assert.equal(isEducationalFilesEnabled(), true);
      assert.equal(isStudentPreviewsEnabled(), true);
    } finally {
      if (prevEnabled === undefined) delete process.env.EDUCATIONAL_FILES_ENABLED;
      else process.env.EDUCATIONAL_FILES_ENABLED = prevEnabled;
      if (prevPreviews === undefined) delete process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED;
      else process.env.EDUCATIONAL_FILES_STUDENT_PREVIEWS_ENABLED = prevPreviews;
    }
  });

  it('fails closed (503 FEATURE_DISABLED) across routes when feature flag is disabled', async () => {
    resetState();
    featureEnabled = false;

    const studentStatus = await apiRequest('student1', '/status');
    assert.equal(studentStatus.status, 403);

    const staffStatus = await apiRequest('teacherA', '/status');
    assert.equal(staffStatus.status, 200);
    assert.equal(staffStatus.json.enabled, false);
    assert.equal(staffStatus.json.studentPreviewsEnabled, false);

    for (const [method, routePath, body] of [
      ['GET', '/', undefined],
      ['POST', '/uploads/init', { fileName: 'a.pdf', mimeType: 'application/pdf', totalBytes: 100 }],
      ['POST', `/${VALID_PDF_ID}/signed-url`, { mode: 'inline' }],
      ['PATCH', `/${VALID_PDF_ID}`, { title: 'New' }],
      ['DELETE', `/${VALID_PDF_ID}`, undefined],
    ] as const) {
      const res = await apiRequest('admin1', routePath, { method, body });
      assert.equal(res.status, 503, `Expected 503 for ${method} ${routePath}, got ${res.status}`);
      assert.equal(res.json.code, 'FEATURE_DISABLED');
    }
  });

  it('GET /status is strictly staff/admin-only and omits infrastructure details', async () => {
    resetState();

    assert.equal((await apiRequest(null, '/status')).status, 401);
    assert.equal((await apiRequest('student1', '/status')).status, 403);

    for (const actor of ['teacherA', 'admin1'] as const) {
      const res = await apiRequest(actor, '/status');
      assert.equal(res.status, 200);
      for (const secretKey of [
        'missingR2Keys',
        'supabaseConfigured',
        'schemaReady',
        'signedUrlTtlSeconds',
      ]) {
        assert.equal(Object.prototype.hasOwnProperty.call(res.json, secretKey), false);
      }
      assert.equal(typeof res.json.enabled, 'boolean');
      assert.equal(typeof res.json.studentPreviewsEnabled, 'boolean');
      assert.equal(typeof res.json.r2Configured, 'boolean');
      assert.ok(Array.isArray(res.json.missingR2Env));
      assert.ok(Array.isArray(res.json.allowedExtensions));
    }
  });

  it('sanitizes tabs, DEL, C0/C1 control chars, and consecutive dots in filenames (H2)', () => {
    const cases = [
      'chapter..1.pdf',
      'a...b..c.pdf',
      'lesson\t1\x7f\x85.pdf',
      'note\r\n\x00\x0b\x0c.pdf',
      'lesson..pdf',
      '..pdf',
      `${'x'.repeat(63)}.y.pdf`,
      `${'x'.repeat(63)}..pdf`,
    ];

    for (const fileName of cases) {
      const res = validateDeclaredFile({
        fileName,
        mimeType: 'application/pdf',
        totalBytes: 1024,
      });
      assert.equal(res.ok, true, `Expected valid sanitized result for ${JSON.stringify(fileName)}`);
      if (res.ok) {
        assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(res.originalFileName), false, `control char in original: ${fileName}`);
        assert.equal(res.sanitizedFileName.includes('..'), false, `double dot in sanitized: ${res.sanitizedFileName}`);
        assert.match(res.sanitizedFileName, /^[A-Za-z0-9._-]{1,120}$/);
        assert.equal(res.sanitizedFileName.endsWith('.pdf'), true);
      }
    }

    // Object key validator rejects tab, DEL, and C1 control chars too
    assert.equal(isValidR2ObjectKey(`${VALID_OBJECT_KEY}`), true);
    assert.equal(isValidR2ObjectKey(VALID_OBJECT_KEY.replace('lesson', 'les\tson')), false);
    assert.equal(isValidR2ObjectKey(VALID_OBJECT_KEY.replace('lesson', 'les\x7fon')), false);
    assert.equal(isValidR2ObjectKey(VALID_OBJECT_KEY.replace('lesson', 'les\x85on')), false);
  });

  it('sanitizes text fields and normalizes empty display names to null on create RPC (H2/M6)', async () => {
    resetState();

    const { completeRes } = await runChunkedUpload(
      'teacherEmptyName',
      {
        fileName: 'chapter..1\t\x7f.pdf',
        title: 'عنوان\tاختباري\x7f\r\nجديد',
        topic: 'موضوع\tفرعي\x00معدل',
        description: 'وصف\tمع\x7fمحارف\x85تحكم',
        sourceName: 'مصدر\tرسمي\x7f',
        // Attempt to spoof actor fields from client
        actor_uid: 'spoof-uid',
        actor_role: 'admin',
        uploaded_by_uid: 'spoof-uid',
      },
      {
        actor_uid: 'spoof-uid',
        actor_role: 'admin',
      }
    );

    assert.equal(completeRes.status, 201, completeRes.text);
    assert.equal(dbState.directTableWrites.length, 0);
    assert.equal(dbState.rpcCalls.length, 1);

    const call = dbState.rpcCalls[0];
    assert.equal(call.name, 'edu_file_create_with_audit');
    assert.deepEqual(Object.keys(call.args).sort(), EXPECTED_CREATE_RPC_KEYS);

    // Verified Firebase context ONLY (never client spoofed fields)
    assert.equal(call.args.p_actor_uid, ACTORS.teacherEmptyName.uid);
    assert.equal(call.args.p_actor_role, 'teacher');
    assert.equal(call.args.p_uploader_name, null);
    assert.equal(call.args.p_integrity_verified, true);
    assert.equal(call.args.p_sanitized_filename.includes('..'), false);
    assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(call.args.p_original_filename), false);
    assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(call.args.p_title), false);
    assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(call.args.p_topic), false);
    assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(call.args.p_description), false);
    assert.equal(/[\x00-\x1F\x7F-\x9F]/.test(call.args.p_source_name), false);
    assertNoForbiddenKeysDeep(completeRes.json, 'create response');
  });

  it('replace RPC resets preview state (ready/failed), enforces optimistic version, strips previous_object_key, and cleans up safely (H1/M1/M5)', async () => {
    resetState();
    dbState.rowsById.set(
      VALID_PDF_ID,
      makeValidStoredRow({
        version: 2,
        preview_status: 'ready',
        preview_version: 2,
        preview_page_count: 14,
        preview_object_prefix: `educational-file-previews/${VALID_PDF_ID}/v2/`,
        preview_generated_at: '2026-12-10T00:00:00.000Z',
      })
    );

    // Stale expectedVersion fails BEFORE uploading to R2
    const staleRes = await runChunkedUpload('teacherA', {
      replaceFileId: VALID_PDF_ID,
      expectedVersion: 1,
    });
    assert.equal(staleRes.initRes.status, 409);
    assert.equal(staleRes.initRes.json.code, 'VERSION_CONFLICT');
    assert.equal(uploadedR2Keys.length, 0);
    assert.equal(dbState.rpcCalls.length, 0);

    // Teacher B denied replacing Teacher A's file
    const deniedRes = await runChunkedUpload('teacherB', {
      replaceFileId: VALID_PDF_ID,
    });
    assert.equal(deniedRes.initRes.status, 403);
    assert.equal(uploadedR2Keys.length, 0);

    // Valid replacement succeeds via edu_file_replace_with_audit and cleans up old object AFTER RPC commit
    const okRes = await runChunkedUpload(
      'teacherA',
      { replaceFileId: VALID_PDF_ID, expectedVersion: 2 },
      { expectedVersion: 2 }
    );
    assert.equal(okRes.completeRes.status, 200, okRes.completeRes.text);
    assert.equal(okRes.completeRes.json.replaced, true);
    assert.equal(dbState.directTableWrites.length, 0);
    assertNoForbiddenKeysDeep(okRes.completeRes.json, 'replace response');

    const call = dbState.rpcCalls[0];
    assert.equal(call.name, 'edu_file_replace_with_audit');
    assert.deepEqual(Object.keys(call.args).sort(), EXPECTED_REPLACE_RPC_KEYS);
    assert.equal(call.args.p_file_id, VALID_PDF_ID);
    assert.equal(call.args.p_expected_version, 2);
    assert.equal(call.args.p_actor_uid, ACTORS.teacherA.uid);
    assert.equal(call.args.p_actor_role, 'teacher');

    // Sequence: upload new -> commit RPC -> delete old
    assert.equal(uploadedR2Keys.length, 1);
    const newKey = uploadedR2Keys[0];
    assert.notEqual(newKey, VALID_OBJECT_KEY);
    assert.deepEqual(dbState.callSequence, [
      `r2:upload:${newKey}`,
      'rpc:edu_file_replace_with_audit',
      `r2:delete:${VALID_OBJECT_KEY}`,
    ]);

    const storedAfter = dbState.rowsById.get(VALID_PDF_ID)!;
    assert.equal(storedAfter.version, 3);
    assert.equal(storedAfter.preview_status, 'pending');
    assert.equal(storedAfter.preview_version, null);
    assert.equal(storedAfter.preview_page_count, null);
    assert.equal(storedAfter.preview_object_prefix, null);
    assert.equal(storedAfter.preview_generated_at, null);
    assert.equal(storedAfter.preview_error_code, null);
  });

  it('replace RPC failure rolls back ONLY newly uploaded R2 object and never deletes existing object (even if same key)', async () => {
    // Case 1: Concurrent version conflict (40001)
    resetState();
    dbState.rpcError = { code: '40001', message: 'EDU_FILE_VERSION_CONFLICT' };
    const conflictRes = await runChunkedUpload('teacherA', {
      replaceFileId: VALID_PDF_ID,
      expectedVersion: 1,
    });
    assert.equal(conflictRes.completeRes.status, 409);
    assert.equal(conflictRes.completeRes.json.code, 'VERSION_CONFLICT');
    assert.equal(uploadedR2Keys.length, 1);
    assert.deepEqual(deletedR2Keys, [uploadedR2Keys[0]]);
    assert.equal(deletedR2Keys.includes(VALID_OBJECT_KEY), false);

    // Case 2: Same R2 object key rejected by RPC -> MUST NOT delete existing object!
    resetState();
    uploadOverrideKey = VALID_OBJECT_KEY;
    const sameKeyRes = await runChunkedUpload('teacherA', {
      replaceFileId: VALID_PDF_ID,
      expectedVersion: 1,
    });
    assert.equal(sameKeyRes.completeRes.status, 400);
    assert.equal(sameKeyRes.completeRes.json.code, 'INVALID_RECORD');
    assert.equal(deletedR2Keys.length, 0);
  });

  it('PATCH /:id uses edu_file_update_metadata_with_audit, omits updated_by_uid, rejects empty patch and invalid expectedVersion (M3/M6)', async () => {
    resetState();

    // Empty patch -> 400 without calling RPC
    const emptyRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: {},
    });
    assert.equal(emptyRes.status, 400);
    assert.equal(emptyRes.json.code, 'EMPTY_PATCH');
    assert.equal(dbState.rpcCalls.length, 0);

    // Only spoofed/forbidden keys -> 400 EMPTY_PATCH without calling RPC
    const spoofOnlyRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: {
        updated_by_uid: 'spoof',
        actor_uid: 'spoof',
        actor_role: 'admin',
        r2_object_key: 'evil',
      },
    });
    assert.equal(spoofOnlyRes.status, 400);
    assert.equal(spoofOnlyRes.json.code, 'EMPTY_PATCH');
    assert.equal(dbState.rpcCalls.length, 0);

    // Invalid expectedVersion -> 400 without calling RPC
    for (const badVersion of [0, -1, 1.5, 'abc']) {
      const badVerRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
        method: 'PATCH',
        body: { title: 'Valid', expectedVersion: badVersion },
      });
      assert.equal(badVerRes.status, 400);
      assert.equal(badVerRes.json.code, 'INVALID_EXPECTED_VERSION');
    }
    assert.equal(dbState.rpcCalls.length, 0);

    // Teacher B denied
    const deniedRes = await apiRequest('teacherB', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: { title: 'Unauthorized' },
    });
    assert.equal(deniedRes.status, 403);
    assert.equal(dbState.rpcCalls.length, 0);

    // Valid PATCH sends exact RPC args without updated_by_uid
    const okRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: {
        title: 'عنوان\tمحدث\x7f',
        expectedVersion: 1,
        updated_by_uid: 'spoof-uid',
        actor_uid: 'spoof-uid',
        actor_role: 'admin',
      },
    });
    assert.equal(okRes.status, 200, okRes.text);
    assert.equal(dbState.directTableWrites.length, 0);
    assertNoForbiddenKeysDeep(okRes.json, 'PATCH response');

    const call = dbState.rpcCalls[0];
    assert.equal(call.name, 'edu_file_update_metadata_with_audit');
    assert.deepEqual(Object.keys(call.args).sort(), EXPECTED_UPDATE_RPC_KEYS);
    assert.equal(call.args.p_file_id, VALID_PDF_ID);
    assert.equal(call.args.p_actor_uid, ACTORS.teacherA.uid);
    assert.equal(call.args.p_actor_role, 'teacher');
    assert.equal(call.args.p_expected_version, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(call.args.p_patch, 'updated_by_uid'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(call.args.p_patch, 'actor_uid'), false);
    assert.equal(call.args.p_patch.title, 'عنوان محدث');

    // Stale expectedVersion -> 409 VERSION_CONFLICT
    const conflictRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: { title: 'Stale', expectedVersion: 99 },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.json.code, 'VERSION_CONFLICT');
  });

  it('DELETE /:id commits RPC before best-effort R2 deletion, refuses invalid keys, and strips previous_object_key', async () => {
    // Invalid object key refused before RPC or R2 deletion
    resetState();
    dbState.rowsById.set(VALID_PDF_ID, makeValidStoredRow({ r2_object_key: '../escape/target.pdf' }));
    const badKeyRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, { method: 'DELETE' });
    assert.equal(badKeyRes.status, 500);
    assert.equal(badKeyRes.json.code, 'INVALID_STORAGE_METADATA');
    assert.equal(dbState.rpcCalls.length, 0);
    assert.equal(deletedR2Keys.length, 0);

    // Invalid expectedVersion refused before RPC
    resetState();
    const badVerRes = await apiRequest('teacherA', `/${VALID_PDF_ID}?expectedVersion=0`, {
      method: 'DELETE',
    });
    assert.equal(badVerRes.status, 400);
    assert.equal(badVerRes.json.code, 'INVALID_EXPECTED_VERSION');
    assert.equal(dbState.rpcCalls.length, 0);

    // RPC version conflict leaves R2 untouched
    resetState();
    const conflictRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'DELETE',
      body: { expectedVersion: 5 },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.json.code, 'VERSION_CONFLICT');
    assert.equal(deletedR2Keys.length, 0);
    assert.ok(dbState.rowsById.has(VALID_PDF_ID));

    // Success: RPC commits BEFORE R2 delete; even if R2 delete throws, response is 200 without leaking keys
    resetState();
    deleteR2Error = new Error('transient R2 delete timeout');
    const okRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'DELETE',
      body: { expectedVersion: 1 },
    });
    assert.equal(okRes.status, 200, okRes.text);
    assert.deepEqual(okRes.json, { success: true, id: VALID_PDF_ID });
    assertNoForbiddenKeysDeep(okRes.json, 'DELETE response');
    assert.equal(dbState.directTableWrites.length, 0);
    assert.equal(dbState.rowsById.has(VALID_PDF_ID), false);
    assert.deepEqual(dbState.callSequence, [
      'rpc:edu_file_delete_with_audit',
      `r2:delete:${VALID_OBJECT_KEY}`,
    ]);
    assert.deepEqual(Object.keys(dbState.rpcCalls[0].args).sort(), EXPECTED_DELETE_RPC_KEYS);
    assert.equal(dbState.rpcCalls[0].args.p_actor_uid, ACTORS.teacherA.uid);
    assert.equal(dbState.rpcCalls[0].args.p_actor_role, 'teacher');
    assert.equal(dbState.rpcCalls[0].args.p_expected_version, 1);
  });

  it('buildSafeAuditMetadata strips reserved server keys and enforces 16 KB byte cap', () => {
    const cleaned = buildSafeAuditMetadata({
      actor_uid: 'spoof',
      actor_role: 'admin',
      action: 'DELETE',
      file_id: 'fake',
      version: 999,
      previous_object_key: 'fake/key.pdf',
      new_object_key: 'fake/new.pdf',
      r2_bucket: 'fake-bucket',
      r2_object_key: 'fake/key.pdf',
      sha256: 'deadbeef',
      sizeBytes: 1,
      originalFileName: 'spoof.pdf',
      title: 'spoof',
      updatedFields: ['title'],
      uploadId: 'abc\t123\x7f',
    });
    assert.deepEqual(cleaned, { uploadId: 'abc 123' });

    const oversized: Record<string, string> = {};
    for (let i = 0; i < 100; i += 1) {
      oversized[`k${i}`] = 'a'.repeat(200);
    }
    assert.throws(() => buildSafeAuditMetadata(oversized), /AUDIT_METADATA_TOO_LARGE/);
  });

  it('fails closed on RPC audit errors, missing RPC (PGRST202/42883), and SIGNED_URL_ISSUED audit errors', async () => {
    // SIGNED_URL_ISSUED audit failure -> 503 before createSignedUrl
    resetState();
    dbState.auditError = { code: '42501', message: 'audit insert failed' };
    const signedRes = await apiRequest('teacherA', `/${VALID_PDF_ID}/signed-url`, {
      method: 'POST',
      body: { mode: 'inline' },
    });
    assert.equal(signedRes.status, 503);
    assert.equal(signedRes.json.code, 'AUDIT_LOG_FAILED');
    assert.equal(signedUrlCalls.length, 0);

    // Atomic RPC audit failure rolls back new R2 object on create
    resetState();
    dbState.rpcError = { code: '42501', message: 'educational_file_audit_logs permission denied' };
    const createRes = await runChunkedUpload('teacherA');
    assert.equal(createRes.completeRes.status, 500);
    assert.equal(createRes.completeRes.json.code, 'AUDIT_LOG_FAILED');
    assert.deepEqual(deletedR2Keys, uploadedR2Keys);

    // Atomic RPC audit failure on replace rolls back ONLY new object
    resetState();
    dbState.rpcError = { code: '42501', message: 'EDU_FILE_AUDIT_IMMUTABLE' };
    const replaceRes = await runChunkedUpload('teacherA', { replaceFileId: VALID_PDF_ID });
    assert.equal(replaceRes.completeRes.status, 500);
    assert.equal(replaceRes.completeRes.json.code, 'AUDIT_LOG_FAILED');
    assert.deepEqual(deletedR2Keys, uploadedR2Keys);
    assert.equal(deletedR2Keys.includes(VALID_OBJECT_KEY), false);

    // Missing RPC returns 503 SCHEMA_MISSING
    resetState();
    dbState.rpcError = { code: 'PGRST202', message: 'Could not find the function' };
    const patchRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, {
      method: 'PATCH',
      body: { title: 'Updated' },
    });
    assert.equal(patchRes.status, 503);
    assert.equal(patchRes.json.code, 'SCHEMA_MISSING');

    const delRes = await apiRequest('teacherA', `/${VALID_PDF_ID}`, { method: 'DELETE' });
    assert.equal(delRes.status, 503);
    assert.equal(delRes.json.code, 'SCHEMA_MISSING');
    assert.equal(deletedR2Keys.length, 0);
  });

  it('POST /:id/signed-url denies students for BOTH inline and attachment modes and enforces teacher ownership', async () => {
    resetState();

    assert.equal(
      (await apiRequest(null, `/${PUBLISHED_PDF_ID}/signed-url`, { method: 'POST', body: { mode: 'inline' } })).status,
      401
    );

    for (const mode of ['inline', 'attachment'] as const) {
      const res = await apiRequest('student1', `/${PUBLISHED_PDF_ID}/signed-url`, {
        method: 'POST',
        body: { mode },
      });
      assert.equal(res.status, 403);
      assert.equal(res.json?.url, undefined);
    }
    assert.equal(signedUrlCalls.length, 0);

    // Teacher B denied private file, allowed published file
    assert.equal(
      (await apiRequest('teacherB', `/${VALID_PDF_ID}/signed-url`, { method: 'POST', body: { mode: 'inline' } })).status,
      403
    );
    assert.equal(
      (await apiRequest('teacherB', `/${PUBLISHED_PDF_ID}/signed-url`, { method: 'POST', body: { mode: 'inline' } })).status,
      200
    );

    // Teacher A owner: audit runs BEFORE createSignedUrl
    dbState.callSequence = [];
    const ownerRes = await apiRequest('teacherA', `/${VALID_PDF_ID}/signed-url`, {
      method: 'POST',
      body: { mode: 'attachment' },
    });
    assert.equal(ownerRes.status, 200);
    assert.deepEqual(dbState.callSequence, ['audit:SIGNED_URL_ISSUED', 'createSignedUrl']);
    assert.equal(signedUrlCalls.at(-1)?.expectedBucket, TEST_BUCKET);

    // Admin allowed
    assert.equal(
      (await apiRequest('admin1', `/${VALID_PDF_ID}/signed-url`, { method: 'POST', body: { mode: 'inline' } })).status,
      200
    );
  });

  it('validates storage invariants before issuing signed URLs and fails closed on invalid metadata', async () => {
    const invalidCases: Array<{ name: string; overrides: Record<string, any>; expectedReason: string }> = [
      { name: 'invalid storage_provider', overrides: { storage_provider: 'supabase' }, expectedReason: 'invalid_storage_provider' },
      { name: 'is_private false', overrides: { is_private: false }, expectedReason: 'object_not_private' },
      { name: 'bucket mismatch', overrides: { r2_bucket: 'other-bucket' }, expectedReason: 'bucket_mismatch' },
      { name: 'path traversal object key', overrides: { r2_object_key: 'educational-files/pdf/math/2026-12/../../secret.pdf' }, expectedReason: 'invalid_object_key' },
      { name: 'spoofed html mime', overrides: { mime_type: 'text/html' }, expectedReason: 'invalid_mime_type' },
      { name: 'integrity_verified false', overrides: { integrity_verified: false }, expectedReason: 'integrity_not_verified' },
      { name: 'version zero', overrides: { version: 0 }, expectedReason: 'invalid_version' },
    ];

    for (const tc of invalidCases) {
      resetState();
      const badRow = makeValidStoredRow(tc.overrides);
      assert.deepEqual(validateStoredFileForSignedUrl(badRow, TEST_BUCKET), { ok: false, reason: tc.expectedReason }, tc.name);
      dbState.rowsById.set(VALID_PDF_ID, badRow);
      const res = await apiRequest('admin1', `/${VALID_PDF_ID}/signed-url`, {
        method: 'POST',
        body: { mode: 'inline' },
      });
      assert.equal(res.status, 500, tc.name);
      assert.equal(res.json.code, 'INVALID_STORAGE_METADATA', tc.name);
      assert.equal(signedUrlCalls.length, 0, tc.name);
    }

    assert.equal(isCanonicalMimeForRecord({ fileCategory: 'pdf', fileExtension: '.pdf', mimeType: 'application/pdf' }), true);
    assert.equal(SAFE_UUID_RE.test(VALID_PDF_ID), true);
  });

  it('createPresignedR2DownloadUrl enforces object key, canonical MIME, and expected bucket', async () => {
    await assert.rejects(
      () => createPresignedR2DownloadUrl({ objectKey: '../etc/passwd', fileName: 'x.pdf', mimeType: 'application/pdf' }),
      /INVALID_R2_OBJECT_KEY/
    );
    await assert.rejects(
      () => createPresignedR2DownloadUrl({ objectKey: VALID_OBJECT_KEY, fileName: 'x.html', mimeType: 'text/html' }),
      /INVALID_MIME_TYPE/
    );
    await assert.rejects(
      () => createPresignedR2DownloadUrl({ objectKey: VALID_OBJECT_KEY, fileName: 'x.pdf', mimeType: 'application/pdf', expectedBucket: 'wrong-bucket' }),
      /INVALID_R2_BUCKET/
    );
  });

  it('GET / fails closed with 503 SCHEMA_MISSING when table is missing and strips forbidden keys', async () => {
    resetState();
    const listRes = await apiRequest('teacherA', '/');
    assert.equal(listRes.status, 200);
    assertNoForbiddenKeysDeep(listRes.json, 'GET /');

    const sanitized = sanitizePublicFileRow(
      { ...makeValidStoredRow(), preview_object_prefix: 'leak/', previous_object_key: 'leak/' },
      { canEdit: true, canDelete: true }
    );
    assertNoForbiddenKeysDeep(sanitized, 'sanitizePublicFileRow');

    for (const err of [
      { code: '42P01', message: 'relation "public.educational_files" does not exist' },
      { code: 'PGRST205', message: "Could not find the table 'public.educational_files' in the schema cache" },
    ]) {
      dbState.listError = err;
      const res = await apiRequest('teacherA', '/');
      assert.equal(res.status, 503);
      assert.equal(res.json.code, 'SCHEMA_MISSING');
      assert.equal(res.json.files, undefined);
    }
  });

  it('retrieveUnifiedCurriculumRag respects EDUCATIONAL_FILES_ENABLED, validates UUID, and marks degradedSources', async () => {
    const prevEnv = process.env.EDUCATIONAL_FILES_ENABLED;
    const makeRagMockSupabase = (opts: { eduFilesError?: any; eduFilesData?: any[]; onEduQuery?: (f: Array<[string, any]>) => void }) => ({
      from(table: string) {
        const eqFilters: Array<[string, any]> = [];
        const builder: any = {
          select: () => builder,
          limit: () => builder,
          eq(col: string, val: any) {
            eqFilters.push([col, val]);
            return builder;
          },
          then(resolve: any, reject: any) {
            if (table === 'educational_files') {
              opts.onEduQuery?.(eqFilters);
              return Promise.resolve({
                data: opts.eduFilesError ? null : opts.eduFilesData || [],
                error: opts.eduFilesError || null,
              }).then(resolve, reject);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    });
    const mockFirestoreRag = async () => ({ sources: [], resolvedContext: {}, availableMinisterialQuestions: [] });

    try {
      delete process.env.EDUCATIONAL_FILES_ENABLED;
      let eduQueried = false;
      const disabledRes = await retrieveUnifiedCurriculumRag(
        'الأعداد المركبة',
        { educationalFileId: 'invalid-uuid' },
        {},
        { supabaseAdmin: makeRagMockSupabase({ onEduQuery: () => { eduQueried = true; } }) as any, retrieveFirestore: mockFirestoreRag as any }
      );
      assert.equal(eduQueried, false);
      assert.equal(disabledRes.degradedSources, undefined);

      process.env.EDUCATIONAL_FILES_ENABLED = 'true';
      const badIdRes = await retrieveUnifiedCurriculumRag(
        'الأعداد المركبة',
        { educationalFileId: 'not-a-uuid; DROP TABLE' },
        {},
        { supabaseAdmin: makeRagMockSupabase({ onEduQuery: () => { eduQueried = true; } }) as any, retrieveFirestore: mockFirestoreRag as any }
      );
      assert.equal(eduQueried, false);
      assert.deepEqual(badIdRes.degradedSources, ['educational_files']);

      const okRes = await retrieveUnifiedCurriculumRag(
        'الأعداد المركبة',
        { educationalFileId: VALID_PDF_ID },
        {},
        {
          supabaseAdmin: makeRagMockSupabase({
            eduFilesData: [{ id: VALID_PDF_ID, title: 'ملزمة', source_name: 'الكتاب', source_type: 'textbook', original_filename: 'c.pdf', page_number: 1, description: 'desc', visibility: 'published' }],
          }) as any,
          retrieveFirestore: mockFirestoreRag as any,
        }
      );
      assert.equal(okRes.degradedSources, undefined);
      assert.equal(okRes.sources.length, 1);
      assertNoForbiddenKeysDeep(okRes, 'retrieveUnifiedCurriculumRag success');
    } finally {
      if (prevEnv === undefined) delete process.env.EDUCATIONAL_FILES_ENABLED;
      else process.env.EDUCATIONAL_FILES_ENABLED = prevEnv;
    }
  });

  it('static contract check (not PostgreSQL execution): migration 0008 and route code satisfy E2.2 constraints', () => {
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/0008_educational_files_r2_hardened.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // M1: reset ALL preview metadata when NEW.preview_status = 'failed'
    assert.match(sql, /ELSIF NEW\.preview_status = 'failed' THEN/);
    assert.match(sql, /NEW\.preview_status := CASE/);

    // M2: tightened preview state consistency checks
    assert.match(sql, /preview_status = 'failed'[\s\S]*?preview_error_code IS NOT NULL[\s\S]*?preview_page_count IS NULL[\s\S]*?preview_object_prefix IS NULL[\s\S]*?preview_generated_at IS NULL/);
    assert.match(sql, /preview_status = 'pending'[\s\S]*?preview_version IS NULL[\s\S]*?preview_page_count IS NULL[\s\S]*?preview_object_prefix IS NULL[\s\S]*?preview_generated_at IS NULL[\s\S]*?preview_error_code IS NULL/);
    assert.match(sql, /preview_status = 'processing'[\s\S]*?preview_version = version[\s\S]*?preview_page_count IS NULL/);

    // L1: 16 KB audit metadata limit in table CHECK and all 4 RPCs
    assert.match(sql, /octet_length\(metadata::pg_catalog\.text\) <= 16384/);
    assert.equal((sql.match(/octet_length\(v_meta::pg_catalog\.text\) > 16384/g) || []).length, 4);

    // L2: no GRANT EXECUTE on edu_file_public_projection
    assert.equal(/GRANT EXECUTE ON FUNCTION public\.edu_file_public_projection/.test(sql), false);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.edu_file_public_projection\(public\.educational_files\) FROM PUBLIC, anon, authenticated, service_role;/);

    // L7: explicit new-object-key check in edu_file_replace_with_audit
    assert.match(sql, /IF p_r2_object_key IS NULL OR p_r2_object_key IS NOT DISTINCT FROM v_existing\.r2_object_key THEN/);

    // L8: explicit positive expected_version check in metadata update and delete RPCs
    assert.equal((sql.match(/IF p_expected_version IS NOT NULL AND p_expected_version < 1 THEN/g) || []).length, 2);

    // Zero direct table writes on educational_files in route file
    const routePath = path.resolve(process.cwd(), 'server/routes/educationalFiles.ts');
    const routeSrc = fs.readFileSync(routePath, 'utf8');
    assert.equal(/\.from\(['"]educational_files['"]\)\s*\.(insert|update|delete)\(/.test(routeSrc), false);
    assert.equal(/auth\.users/.test(routeSrc), false);
    assert.match(routeSrc, /rpc\(\s*'edu_file_create_with_audit'/);
    assert.match(routeSrc, /rpc\(\s*'edu_file_replace_with_audit'/);
    assert.match(routeSrc, /rpc\(\s*'edu_file_update_metadata_with_audit'/);
    assert.match(routeSrc, /rpc\(\s*'edu_file_delete_with_audit'/);
  });
});
