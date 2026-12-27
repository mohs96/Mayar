export type EducationalFileCategory = 'pdf' | 'docx' | 'image';

export type EducationalSourceType =
  | 'textbook'
  | 'teacher_notes'
  | 'ministerial'
  | 'worksheet'
  | 'solution'
  | 'reference'
  | 'other';

export type EducationalFileVisibility = 'private' | 'published' | 'archived';

export interface EducationalFileRecord {
  id: string;
  title: string;
  description: string | null;
  subject_id: string | null;
  subject_name: string;
  textbook_id?: string | null;
  chapter_id: string | null;
  chapter_name: string | null;
  unit_id: string | null;
  lesson_id: string | null;
  lecture_name: string | null;
  topic: string;
  source_type: EducationalSourceType;
  source_name: string;
  original_filename: string;
  sanitized_filename: string;
  page_number: number | null;
  page_range: string | null;
  file_category: EducationalFileCategory;
  file_extension: string;
  mime_type: string;
  size_bytes: number;
  checksum_sha256: string;
  integrity_verified: boolean;
  storage_provider: string;
  storage_bucket?: string | null;
  storage_key?: string | null;
  is_private: boolean;
  visibility: EducationalFileVisibility;
  version: number;
  replaced_at: string | null;
  uploaded_by_uid: string;
  uploader_name: string | null;
  uploader_role: string;
  created_at: string;
  updated_at: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface EducationalFilesSystemStatus {
  enabled?: boolean;
  studentPreviewsEnabled?: boolean;
  r2Configured: boolean;
  missingR2Keys: string[];
  missingR2Env?: string[];
  supabaseStorageReady?: boolean;
  activeStorageProvider?: 'cloudflare_r2' | 'supabase' | 'none';
  preferredStorageMode?: 'auto' | 'r2' | 'supabase';
  signedUrlTtlSeconds: number;
  supabaseConfigured: boolean;
  schemaReady: boolean;
  allowedExtensions: string[];
  limits: {
    pdfMaxBytes: number;
    docxMaxBytes: number;
    imageMaxBytes: number;
  };
}

export interface EducationalFileUploadMetadata {
  title?: string;
  description?: string;
  subjectId?: string;
  subjectName: string;
  textbookId?: string;
  chapterId?: string;
  chapterName?: string;
  unitId?: string;
  lessonId?: string;
  lectureName?: string;
  topic: string;
  sourceType: EducationalSourceType;
  sourceName: string;
  pageNumber?: number | null;
  pageRange?: string;
  visibility: EducationalFileVisibility;
  replaceFileId?: string;
  storageProvider?: 'cloudflare_r2' | 'supabase';
}

export interface EducationalFileUploadProgress {
  phase: 'validating' | 'initializing' | 'uploading' | 'verifying_r2' | 'completed';
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  currentChunk: number;
  totalChunks: number;
  fileName: string;
  stageLabel: string;
}

export interface EducationalSignedUrlResponse {
  url: string;
  expiresInSeconds: number;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  fileCategory: EducationalFileCategory;
}
