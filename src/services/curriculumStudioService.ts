import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { uploadLocalFileToMiyar } from './unifiedUploadService';
import { educationalFilesService } from './educationalFilesService';
import type { DomainProfile } from '../../shared/curriculumTypes';
import type {
  EducationalFileRecord,
  EducationalFileUploadProgress,
} from '../types/educationalFiles';

export interface RenderedPagePayload {
  pageNumber: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataBase64: string;
}

export interface UploadedStudioFile {
  fileId: string;
  storageKey: string;
  provider: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface TextbookIngestBatchResponse {
  ok: boolean;
  modelUsed: string;
  pagesProcessed: number[];
  summary: {
    insertedUnits: number;
    insertedSets: number;
    insertedExercises: number;
    insertedChunks: number;
  };
  extracted: {
    unitsCount: number;
    problemSetsCount: number;
    exercisesCount: number;
    sourceChunksCount: number;
  };
}

export interface SolutionIngestMatchItem {
  solutionId: string;
  exerciseId: string;
  matched: boolean;
  matchConfidence: number;
  matchReason: string;
  verificationStatus: 'pending' | 'verified' | 'flagged' | 'text_review';
  casEngine: string;
  methodTitleAr: string;
  hint: string;
}

export interface SolutionsIngestBatchResponse {
  ok: boolean;
  modelUsed: string;
  summary: {
    solutionsExtracted: number;
    matchedCount: number;
    createdExtraExercises: number;
    verifiedCount: number;
    flaggedCount: number;
    pendingCount: number;
  };
  results: SolutionIngestMatchItem[];
}

export interface AuditDiagnostic {
  check: string;
  stepNo?: number | null;
  root?: string;
  status: string;
  ok: boolean;
  message: string;
  diff?: string;
}

export interface AuditSolutionStep {
  step_number: number;
  title: string;
  body: string;
  math_latex?: string;
  why_explanation?: string;
  sympy_expr?: string;
  cas_checked?: boolean;
}

export interface AuditSolutionRow {
  id: string;
  exercise_id: string;
  method_title: string;
  steps: AuditSolutionStep[];
  final_answer?: string | null;
  common_mistake?: string | null;
  is_verified: boolean;
  cas_checked: boolean;
  verification_status: 'pending' | 'verified' | 'flagged' | 'text_review';
  verification_log: AuditDiagnostic[];
  source_storage_key?: string | null;
  source_page_number?: number | null;
  matched_exercise_hint?: string | null;
  match_confidence?: number | null;
  status: string;
  created_at: string;
  exercise?: {
    id: string;
    textbook_id: string;
    exercise_code?: string | null;
    title?: string | null;
    statement: string;
  } | null;
}

export interface AuditChunkRow {
  id: string;
  textbook_id: string;
  unit_id?: string | null;
  source_storage_key?: string | null;
  page_number?: number | null;
  block_type: string;
  title?: string | null;
  content_markdown: string;
  verification_status: 'pending' | 'verified' | 'flagged' | 'text_review';
  verification_log: AuditDiagnostic[];
  status: string;
  embedding_model?: string | null;
  created_at: string;
}

export interface AuditQueueResponse {
  solutions: AuditSolutionRow[];
  chunks: AuditChunkRow[];
  counts: { solutions: number; chunks: number };
}

export interface AttemptedModelDiagnosticClient {
  model: string;
  status: number | null;
  code?: string;
  message: string;
}

export class StudioApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly detail?: string;
  public readonly attemptedModels?: AttemptedModelDiagnosticClient[];

  constructor(params: {
    message: string;
    status: number;
    code?: string;
    detail?: string;
    attemptedModels?: AttemptedModelDiagnosticClient[];
  }) {
    super(params.message);
    this.name = 'StudioApiError';
    this.status = params.status;
    this.code = params.code;
    this.detail = params.detail;
    this.attemptedModels = params.attemptedModels;
  }
}

async function studioFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders(init.headers as Record<string, string> | undefined);
  const res = await fetch(url, { ...init, headers });
  const data = await parseJsonResponse<any>(res);
  if (!res.ok) {
    throw new StudioApiError({
      message: data?.error || 'حدث خطأ أثناء تنفيذ العملية.',
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : undefined,
      detail: typeof data?.detail === 'string' ? data.detail : undefined,
      attemptedModels: Array.isArray(data?.attemptedModels) ? data.attemptedModels : undefined,
    });
  }
  return data as T;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadStudioFile(params: {
  file: File;
  textbookId: string;
  subjectName?: string;
  category: 'textbook' | 'solutions';
  onProgress?: (progress: EducationalFileUploadProgress) => void;
}): Promise<UploadedStudioFile> {
  const result = await uploadLocalFileToMiyar(
    params.file,
    {
      title: params.file.name.replace(/\.[^.]+$/, ''),
      subjectName: params.subjectName || 'الرياضيات (السادس العلمي)',
      textbookId: params.textbookId,
      topic: params.category === 'solutions' ? 'حلول نموذجية' : 'كتاب منهجي',
      sourceType: params.category === 'solutions' ? 'solution' : 'textbook',
      sourceName: 'استوديو المنهج',
      visibility: 'published',
    },
    params.onProgress
  );

  return {
    fileId: result.fileId,
    storageKey: result.objectKey,
    provider: result.storageProvider,
    fileName: params.file.name,
    mimeType: params.file.type || 'application/pdf',
    sizeBytes: params.file.size,
  };
}

export async function fetchLibraryPdfsForStudio(): Promise<EducationalFileRecord[]> {
  try {
    const res = await educationalFilesService.listFiles({ category: 'pdf', limit: 100 });
    return res.files || [];
  } catch {
    return [];
  }
}

export function fetchSignedPreviewUrl(storageKey: string): Promise<{ url: string; provider: string }> {
  return studioFetch<{ url: string; provider: string }>(
    `/api/cortex/ingest/file-url?key=${encodeURIComponent(storageKey)}`
  );
}

export function fetchSignedPreviewUrlByFileId(fileId: string): Promise<{
  url: string;
  provider: string;
  storageKey?: string;
  fileName?: string;
  mimeType?: string;
}> {
  return studioFetch(
    `/api/cortex/ingest/file-url?fileId=${encodeURIComponent(fileId)}`
  );
}

export function ingestTextbookBatch(payload: {
  textbookId: string;
  fileId?: string | null;
  storageKey?: string | null;
  sourceStorageKey?: string | null;
  sourceFileName?: string | null;
  pageStart?: number;
  pageEnd?: number;
  pages?: RenderedPagePayload[];
  publishImmediately?: boolean;
}): Promise<TextbookIngestBatchResponse> {
  return studioFetch<TextbookIngestBatchResponse>('/api/cortex/ingest/textbook', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function ingestSolutionsBatch(payload: {
  textbookId: string;
  unitId?: string | null;
  fileId?: string | null;
  storageKey?: string | null;
  sourceStorageKey?: string | null;
  sourceFileName?: string | null;
  pageStart?: number;
  pageEnd?: number;
  pages?: RenderedPagePayload[];
}): Promise<SolutionsIngestBatchResponse> {
  return studioFetch<SolutionsIngestBatchResponse>('/api/cortex/ingest/solutions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAuditQueue(params: {
  status?: string;
  textbookId?: string;
}): Promise<AuditQueueResponse> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.textbookId) qs.set('textbookId', params.textbookId);
  return studioFetch<AuditQueueResponse>(`/api/cortex/audit/queue?${qs.toString()}`);
}

export function reverifySolutionCas(
  solutionId: string,
  steps: AuditSolutionStep[]
): Promise<{
  solutionId: string;
  engine: string;
  overallStatus: 'pending' | 'verified' | 'flagged' | 'text_review';
  casChecked: boolean;
  diagnostics: AuditDiagnostic[];
}> {
  return studioFetch(`/api/cortex/audit/solutions/${encodeURIComponent(solutionId)}/reverify`, {
    method: 'POST',
    body: JSON.stringify({ steps }),
  });
}

export function approveSolution(
  solutionId: string,
  payload: {
    methodTitle: string;
    steps: AuditSolutionStep[];
    finalAnswer: string;
    commonMistake: string;
  }
): Promise<{ ok: boolean }> {
  return studioFetch(`/api/cortex/audit/solutions/${encodeURIComponent(solutionId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function approveChunk(
  chunkId: string,
  payload: { title: string; contentMarkdown: string }
): Promise<{ ok: boolean; embeddingGenerated: boolean; warning?: string }> {
  return studioFetch(`/api/cortex/audit/chunks/${encodeURIComponent(chunkId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function archiveAuditItem(kind: 'solutions' | 'chunks', id: string): Promise<{ ok: boolean }> {
  return studioFetch(`/api/cortex/audit/${kind}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/* ── Inline Quick-Add CRUD (reuses Phase 1 /api/curriculum endpoints) ── */

export function createAcademicStage(payload: { name: string; slug: string; order_index?: number }) {
  return studioFetch<any>('/api/curriculum/stages', {
    method: 'POST',
    body: JSON.stringify({ ...payload, is_active: true }),
  });
}

export function createAcademicGrade(payload: {
  stage_id: string;
  name: string;
  slug: string;
  branch?: string;
}) {
  return studioFetch<any>('/api/curriculum/grades', {
    method: 'POST',
    body: JSON.stringify({ ...payload, is_active: true }),
  });
}

export function createAcademicSubject(payload: {
  stage_id?: string | null;
  grade_id?: string | null;
  title: string;
  slug: string;
  grade_level: string;
  branch: string;
  domain_profile: DomainProfile;
}) {
  return studioFetch<any>('/api/curriculum/subjects', {
    method: 'POST',
    body: JSON.stringify({ ...payload, is_active: true, status: 'published' }),
  });
}

export function createAcademicTextbook(payload: {
  subject_id: string;
  grade_id?: string | null;
  title: string;
  edition_year?: number;
  edition_label?: string;
  page_count?: number;
}) {
  return studioFetch<any>('/api/curriculum/textbooks', {
    method: 'POST',
    body: JSON.stringify({ ...payload, is_active: true, status: 'published' }),
  });
}
