-- ============================================================================
-- 0007_educational_files_r2.sql
-- Educational Files catalog backed by Cloudflare R2 object storage with:
--   * Full academic classification (Subject, Chapter, Lecture, Topic)
--   * Source provenance, original filename, and page number tracking
--   * Strict file type, size, and SHA-256 integrity metadata
--   * Versioned replacement & delete audit log with RLS enforcement
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.educational_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,

  -- Academic classification (Subject -> Chapter -> Lecture -> Topic)
  subject_id text,
  subject_name text NOT NULL DEFAULT 'الرياضيات (السادس العلمي)',
  chapter_id text,
  chapter_name text,
  unit_id text,
  lesson_id text,
  lecture_name text,
  topic text NOT NULL DEFAULT 'عام',

  -- Source provenance, original file name & page reference
  source_type text NOT NULL DEFAULT 'textbook'
    CHECK (source_type IN ('textbook', 'teacher_notes', 'ministerial', 'worksheet', 'solution', 'reference', 'other')),
  source_name text NOT NULL DEFAULT 'المصدر الرسمي',
  original_filename text NOT NULL,
  sanitized_filename text NOT NULL,
  page_number integer CHECK (page_number IS NULL OR (page_number >= 1 AND page_number <= 10000)),
  page_range text,

  -- Validation & integrity
  file_category text NOT NULL CHECK (file_category IN ('pdf', 'docx', 'image')),
  file_extension text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  checksum_sha256 text NOT NULL,
  integrity_verified boolean NOT NULL DEFAULT true,

  -- Cloudflare R2 storage coordinates (private objects accessed via signed URLs)
  storage_provider text NOT NULL DEFAULT 'cloudflare_r2',
  r2_bucket text NOT NULL,
  r2_object_key text NOT NULL UNIQUE,
  r2_etag text,
  is_private boolean NOT NULL DEFAULT true,

  -- Access control, lifecycle & replacement history
  visibility text NOT NULL DEFAULT 'published' CHECK (visibility IN ('private', 'published', 'archived')),
  version integer NOT NULL DEFAULT 1,
  replaced_at timestamptz,
  uploaded_by_uid text NOT NULL,
  uploaded_by_supabase_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploader_name text,
  uploader_role text NOT NULL DEFAULT 'teacher',
  updated_by_uid text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.educational_file_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid,
  action text NOT NULL CHECK (action IN ('UPLOAD', 'REPLACE', 'UPDATE_METADATA', 'DELETE', 'SIGNED_URL_ISSUED')),
  actor_uid text NOT NULL,
  actor_role text NOT NULL,
  previous_object_key text,
  new_object_key text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for fast classification filtering & provenance lookups
CREATE INDEX IF NOT EXISTS idx_edu_files_classification
  ON public.educational_files (subject_name, chapter_name, lecture_name, topic);

CREATE INDEX IF NOT EXISTS idx_edu_files_ids
  ON public.educational_files (subject_id, chapter_id, lesson_id);

CREATE INDEX IF NOT EXISTS idx_edu_files_category_visibility
  ON public.educational_files (file_category, visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_edu_files_uploader
  ON public.educational_files (uploaded_by_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_edu_files_sha256
  ON public.educational_files (checksum_sha256);

CREATE INDEX IF NOT EXISTS idx_edu_file_audit_file_id
  ON public.educational_file_audit_logs (file_id, created_at DESC);

-- Updated-at trigger (uses helper from 0001_roles_and_profiles.sql)
DROP TRIGGER IF EXISTS trg_educational_files_updated_at ON public.educational_files;
CREATE TRIGGER trg_educational_files_updated_at
  BEFORE UPDATE ON public.educational_files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable strict Row Level Security
ALTER TABLE public.educational_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educational_file_audit_logs ENABLE ROW LEVEL SECURITY;

-- Students can read ONLY published educational files; teachers & admins can view all
DROP POLICY IF EXISTS "edu_files_select_published_or_staff" ON public.educational_files;
CREATE POLICY "edu_files_select_published_or_staff" ON public.educational_files
  FOR SELECT TO authenticated
  USING (visibility = 'published' OR public.is_teacher_or_admin());

-- Only teachers and admins can insert/update/delete educational files
DROP POLICY IF EXISTS "edu_files_manage_staff" ON public.educational_files;
CREATE POLICY "edu_files_manage_staff" ON public.educational_files
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- Audit logs visible only to admins; writable by staff
DROP POLICY IF EXISTS "edu_file_audit_select_admin" ON public.educational_file_audit_logs;
CREATE POLICY "edu_file_audit_select_admin" ON public.educational_file_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "edu_file_audit_insert_staff" ON public.educational_file_audit_logs;
CREATE POLICY "edu_file_audit_insert_staff" ON public.educational_file_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_teacher_or_admin());
