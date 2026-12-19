-- ============================================================================
-- 0008_educational_files_r2_hardened.sql
-- Self-contained, hardened Supabase migration for Miyar Educational Files ONLY.
--
-- ARCHITECTURE:
--   * Firebase Auth & Firestore remain the sole production source of truth for
--     users, roles, curriculum, lessons, questions, exams, attempts, results,
--     AI conversations, quotas, progress, and student records.
--   * Supabase stores ONLY:
--       1. public.educational_files            (catalog & preview state)
--       2. public.educational_file_audit_logs  (append-only audit trail)
--   * Cloudflare R2 stores original educational files privately.
--   * Students MUST NEVER receive original R2 URLs, bucket names, object keys,
--     preview object prefixes, or original file bytes.
--
-- DEPENDENCIES:
--   * Completely independent of supabase/migrations/0001..0006.
--   * Replaces the unapproved draft 0007_educational_files_r2.sql (do NOT run 0007).
--   * Requires built-in PostgreSQL 13+ pg_catalog.gen_random_uuid() and standard
--     Supabase roles (anon, authenticated, service_role).
--
-- PRIVILEGE & RLS MODEL:
--   * Direct access for PUBLIC, anon, and authenticated is REVOKED on both tables
--     and on all functions created by this migration.
--   * Row Level Security (RLS) is ENABLED on both tables with ZERO client policies.
--   * service_role bypasses RLS in Supabase. Therefore, the Express backend MUST
--     authenticate callers via Firebase Auth and enforce role/ownership checks
--     server-side BEFORE invoking any query or RPC.
--   * Actor UID/role passed to RPCs MUST come strictly from verified server-side
--     Firebase auth context — NEVER from client request bodies or headers.
--
-- STATUS:
--   * AUTHORED LOCALLY ONLY (Phase E2, revised Phase E2.2). DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. PREFLIGHT SAFETY GUARD
--    Fails loudly and rolls back if any conflicting/partial object already exists
--    or if required roles / built-in functions are unavailable.
-- ============================================================================
DO $$
DECLARE
  v_conflict text;
  v_missing_role text;
BEGIN
  -- Refuse to run if either target relation already exists (any relkind)
  SELECT n.nspname || '.' || c.relname || ' (relkind=' || c.relkind || ')'
    INTO v_conflict
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('educational_files', 'educational_file_audit_logs')
   LIMIT 1;

  IF v_conflict IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42P07',
      MESSAGE = 'PREFLIGHT_ABORT: Conflicting relation already exists: ' || v_conflict || '. Inspect existing schema manually; this migration will not overwrite or drop objects.';
  END IF;

  -- Refuse to run if any helper, trigger function, or RPC name already exists
  SELECT n.nspname || '.' || p.proname
    INTO v_conflict
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN (
       'edu_file_public_projection',
       'edu_files_before_update_guard',
       'edu_files_audit_prevent_mutation',
       'edu_file_create_with_audit',
       'edu_file_replace_with_audit',
       'edu_file_update_metadata_with_audit',
       'edu_file_delete_with_audit'
     )
   LIMIT 1;

  IF v_conflict IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42723',
      MESSAGE = 'PREFLIGHT_ABORT: Conflicting function already exists: ' || v_conflict || '. Inspect existing routines manually; this migration will not use CREATE OR REPLACE to conceal conflicts.';
  END IF;

  -- Verify required Supabase roles exist
  SELECT r.role_name
    INTO v_missing_role
    FROM pg_catalog.unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r(role_name)
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_catalog.pg_roles pr WHERE pr.rolname = r.role_name
   )
   LIMIT 1;

  IF v_missing_role IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42704',
      MESSAGE = 'PREFLIGHT_ABORT: Required role missing: ' || v_missing_role;
  END IF;

  -- Verify built-in gen_random_uuid() is available (PostgreSQL 13+ / Supabase)
  IF NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'pg_catalog'
       AND p.proname = 'gen_random_uuid'
       AND p.pronargs = 0
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42883',
      MESSAGE = 'PREFLIGHT_ABORT: pg_catalog.gen_random_uuid() is unavailable (PostgreSQL 13+ required).';
  END IF;
END;
$$;

-- ============================================================================
-- 2. TABLE: public.educational_files
--    No foreign keys to auth.users, profiles, or Firebase-owned curriculum tables.
-- ============================================================================
CREATE TABLE public.educational_files (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  title text NOT NULL,
  description text,

  -- Academic classification (logical references to Firestore IDs; no cross-system FK)
  subject_id text,
  subject_name text NOT NULL DEFAULT 'الرياضيات (السادس العلمي)',
  chapter_id text,
  chapter_name text,
  unit_id text,
  lesson_id text,
  lecture_name text,
  topic text NOT NULL DEFAULT 'عام',

  -- Source provenance, display filename & page reference
  source_type text NOT NULL DEFAULT 'textbook',
  source_name text NOT NULL DEFAULT 'المصدر الرسمي',
  original_filename text NOT NULL,
  sanitized_filename text NOT NULL,
  page_number integer,
  page_range text,

  -- File validation & cryptographic integrity
  file_category text NOT NULL,
  file_extension text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  checksum_sha256 text NOT NULL,
  integrity_verified boolean NOT NULL DEFAULT true,

  -- Private Cloudflare R2 storage coordinates (server-only; never returned to clients)
  storage_provider text NOT NULL DEFAULT 'cloudflare_r2',
  r2_bucket text NOT NULL,
  r2_object_key text NOT NULL,
  r2_etag text,
  is_private boolean NOT NULL DEFAULT true,

  -- Access control, lifecycle & Firebase actor identity
  -- Defaults to 'private' (fail-closed) if omitted.
  visibility text NOT NULL DEFAULT 'private',
  version integer NOT NULL DEFAULT 1,
  replaced_at timestamptz,
  uploaded_by_uid text NOT NULL,
  -- Retained nullable without FK to auth.users for compatibility with existing backend column probes.
  uploaded_by_supabase_id uuid,
  uploader_name text,
  uploader_role text NOT NULL DEFAULT 'teacher',
  updated_by_uid text,

  -- Protected preview processing metadata (rasterized/watermarked student previews)
  -- preview_object_prefix is strictly internal/server-only and never returned in public projections.
  preview_status text NOT NULL DEFAULT 'pending',
  preview_page_count integer,
  preview_version integer,
  preview_object_prefix text,
  preview_generated_at timestamptz,
  preview_error_code text,

  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  -- Uniqueness
  CONSTRAINT uq_edu_files_r2_object_key UNIQUE (r2_object_key),

  -- Text & filename bounds / safety checks
  CONSTRAINT chk_edu_files_title
    CHECK (pg_catalog.char_length(pg_catalog.btrim(title)) BETWEEN 1 AND 200 AND title !~ '[[:cntrl:]]'),
  CONSTRAINT chk_edu_files_description
    CHECK (description IS NULL OR (pg_catalog.char_length(description) <= 1000)),
  CONSTRAINT chk_edu_files_subject_id
    CHECK (subject_id IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(subject_id)) BETWEEN 1 AND 120 AND subject_id !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_subject_name
    CHECK (pg_catalog.char_length(pg_catalog.btrim(subject_name)) BETWEEN 1 AND 120 AND subject_name !~ '[[:cntrl:]]'),
  CONSTRAINT chk_edu_files_chapter_id
    CHECK (chapter_id IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(chapter_id)) BETWEEN 1 AND 120 AND chapter_id !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_chapter_name
    CHECK (chapter_name IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(chapter_name)) BETWEEN 1 AND 160 AND chapter_name !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_unit_id
    CHECK (unit_id IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(unit_id)) BETWEEN 1 AND 120 AND unit_id !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_lesson_id
    CHECK (lesson_id IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(lesson_id)) BETWEEN 1 AND 120 AND lesson_id !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_lecture_name
    CHECK (lecture_name IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(lecture_name)) BETWEEN 1 AND 160 AND lecture_name !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_topic
    CHECK (pg_catalog.char_length(pg_catalog.btrim(topic)) BETWEEN 1 AND 160 AND topic !~ '[[:cntrl:]]'),
  CONSTRAINT chk_edu_files_source_type
    CHECK (source_type IN ('textbook', 'teacher_notes', 'ministerial', 'worksheet', 'solution', 'reference', 'other')),
  CONSTRAINT chk_edu_files_source_name
    CHECK (pg_catalog.char_length(pg_catalog.btrim(source_name)) BETWEEN 1 AND 160 AND source_name !~ '[[:cntrl:]]'),
  CONSTRAINT chk_edu_files_original_filename
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(original_filename)) BETWEEN 1 AND 180
      AND pg_catalog.strpos(original_filename, '/') = 0
      AND pg_catalog.strpos(original_filename, pg_catalog.chr(92)) = 0
      AND original_filename !~ '[[:cntrl:]]'
    ),
  CONSTRAINT chk_edu_files_sanitized_filename
    CHECK (
      sanitized_filename ~ '^[A-Za-z0-9._-]{1,120}$'
      AND pg_catalog.strpos(sanitized_filename, '..') = 0
      AND pg_catalog.right(pg_catalog.lower(sanitized_filename), pg_catalog.length(file_extension)) = file_extension
    ),
  CONSTRAINT chk_edu_files_page_number
    CHECK (page_number IS NULL OR (page_number >= 1 AND page_number <= 10000)),
  CONSTRAINT chk_edu_files_page_range
    CHECK (page_range IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(page_range)) BETWEEN 1 AND 60 AND page_range !~ '[[:cntrl:]]')),

  -- Strict category / extension / canonical MIME consistency & per-type size limits
  -- Matches server/lib/fileValidator.ts EDUCATIONAL_FILE_RULES exactly:
  --   .pdf  -> 1 GiB   (1073741824 bytes)
  --   .docx -> 100 MiB (104857600 bytes)
  --   image -> 25 MiB  (26214400 bytes)
  CONSTRAINT chk_edu_files_category
    CHECK (file_category IN ('pdf', 'docx', 'image')),
  CONSTRAINT chk_edu_files_mime_extension_category_consistency
    CHECK (
      (file_category = 'pdf'   AND file_extension = '.pdf'  AND mime_type = 'application/pdf')
      OR (file_category = 'docx'  AND file_extension = '.docx' AND mime_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      OR (file_category = 'image' AND file_extension = '.png'  AND mime_type = 'image/png')
      OR (file_category = 'image' AND file_extension IN ('.jpg', '.jpeg') AND mime_type = 'image/jpeg')
      OR (file_category = 'image' AND file_extension = '.webp' AND mime_type = 'image/webp')
      OR (file_category = 'image' AND file_extension = '.gif'  AND mime_type = 'image/gif')
    ),
  CONSTRAINT chk_edu_files_size_bounds
    CHECK (
      size_bytes > 0
      AND (
        (file_category = 'pdf'   AND size_bytes <= 1073741824)
        OR (file_category = 'docx'  AND size_bytes <= 104857600)
        OR (file_category = 'image' AND size_bytes <= 26214400)
      )
    ),
  CONSTRAINT chk_edu_files_sha256_format
    CHECK (checksum_sha256 ~ '^[a-f0-9]{64}$'),

  -- Storage invariants: always private Cloudflare R2 with strict object-key format
  CONSTRAINT chk_edu_files_storage_provider
    CHECK (storage_provider = 'cloudflare_r2'),
  CONSTRAINT chk_edu_files_is_private
    CHECK (is_private IS TRUE),
  CONSTRAINT chk_edu_files_r2_bucket_format
    CHECK (r2_bucket ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  CONSTRAINT chk_edu_files_r2_etag_format
    CHECK (r2_etag IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(r2_etag)) BETWEEN 1 AND 128 AND r2_etag !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_r2_object_key_format
    CHECK (
      r2_object_key ~ '^educational-files/(pdf|docx|image)/[a-z0-9_-]{1,32}/[0-9]{4}-(0[1-9]|1[0-2])/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[A-Za-z0-9._-]+\.(pdf|docx|png|jpg|jpeg|webp|gif)$'
      AND pg_catalog.strpos(r2_object_key, '..') = 0
      AND pg_catalog.strpos(r2_object_key, pg_catalog.chr(92)) = 0
      AND r2_object_key !~ '[[:cntrl:]]'
      AND pg_catalog.split_part(r2_object_key, '/', 2) = file_category
      AND pg_catalog.right(pg_catalog.lower(r2_object_key), pg_catalog.length(file_extension)) = file_extension
    ),

  -- Visibility, version & Firebase identity constraints
  CONSTRAINT chk_edu_files_visibility
    CHECK (visibility IN ('private', 'published', 'archived')),
  CONSTRAINT chk_edu_files_version_positive
    CHECK (version >= 1),
  CONSTRAINT chk_edu_files_replaced_at_after_version_one
    CHECK (version = 1 OR replaced_at IS NOT NULL),
  CONSTRAINT chk_edu_files_uploaded_by_uid
    CHECK (uploaded_by_uid ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  CONSTRAINT chk_edu_files_updated_by_uid
    CHECK (updated_by_uid IS NULL OR updated_by_uid ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  CONSTRAINT chk_edu_files_uploader_name
    CHECK (uploader_name IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(uploader_name)) BETWEEN 1 AND 160 AND uploader_name !~ '[[:cntrl:]]')),
  CONSTRAINT chk_edu_files_uploader_role
    CHECK (uploader_role IN ('teacher', 'admin')),

  -- Preview metadata invariants
  CONSTRAINT chk_edu_files_preview_status
    CHECK (preview_status IN ('pending', 'processing', 'ready', 'failed', 'unsupported')),
  CONSTRAINT chk_edu_files_preview_page_count
    CHECK (preview_page_count IS NULL OR (preview_page_count >= 1 AND preview_page_count <= 2000)),
  CONSTRAINT chk_edu_files_preview_version_positive
    CHECK (preview_version IS NULL OR preview_version >= 1),
  CONSTRAINT chk_edu_files_preview_error_code
    CHECK (preview_error_code IS NULL OR preview_error_code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  CONSTRAINT chk_edu_files_preview_prefix_format
    CHECK (
      preview_object_prefix IS NULL
      OR (
        preview_object_prefix ~ '^educational-file-previews/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/v[1-9][0-9]*/$'
        AND pg_catalog.strpos(preview_object_prefix, '..') = 0
        AND pg_catalog.strpos(preview_object_prefix, pg_catalog.chr(92)) = 0
      )
    ),
  CONSTRAINT chk_edu_files_preview_state_consistency
    CHECK (
      (
        preview_status = 'ready'
        AND preview_version = version
        AND preview_page_count IS NOT NULL
        AND preview_generated_at IS NOT NULL
        AND preview_error_code IS NULL
        AND preview_object_prefix IS NOT NULL
        AND preview_object_prefix = ('educational-file-previews/' || id::text || '/v' || preview_version::text || '/')
      )
      OR (
        preview_status = 'failed'
        AND preview_error_code IS NOT NULL
        AND (preview_version IS NULL OR preview_version = version)
        AND preview_page_count IS NULL
        AND preview_object_prefix IS NULL
        AND preview_generated_at IS NULL
      )
      OR (
        preview_status = 'unsupported'
        AND preview_version IS NULL
        AND preview_page_count IS NULL
        AND preview_object_prefix IS NULL
        AND preview_generated_at IS NULL
        AND preview_error_code IS NULL
      )
      OR (
        preview_status = 'pending'
        AND preview_version IS NULL
        AND preview_page_count IS NULL
        AND preview_object_prefix IS NULL
        AND preview_generated_at IS NULL
        AND preview_error_code IS NULL
      )
      OR (
        preview_status = 'processing'
        AND preview_version = version
        AND preview_page_count IS NULL
        AND preview_object_prefix IS NULL
        AND preview_generated_at IS NULL
        AND preview_error_code IS NULL
      )
    )
);

-- ============================================================================
-- 3. TABLE: public.educational_file_audit_logs
--    Append-only audit trail. Deliberately NO FK on file_id so audit history
--    remains intact after file deletion.
-- ============================================================================
CREATE TABLE public.educational_file_audit_logs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  file_id uuid,
  file_version integer,
  action text NOT NULL,
  actor_uid text NOT NULL,
  actor_role text NOT NULL,
  previous_object_key text,
  new_object_key text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT chk_edu_audit_file_version
    CHECK (file_version IS NULL OR file_version >= 1),
  CONSTRAINT chk_edu_audit_action
    CHECK (
      action IN (
        'UPLOAD',
        'REPLACE',
        'UPDATE_METADATA',
        'DELETE',
        'SIGNED_URL_ISSUED',
        'PREVIEW_GENERATED',
        'PREVIEW_FAILED',
        'PREVIEW_VIEWED'
      )
    ),
  CONSTRAINT chk_edu_audit_actor_uid
    CHECK (actor_uid ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  CONSTRAINT chk_edu_audit_actor_role
    CHECK (actor_role IN ('student', 'teacher', 'admin', 'system')),
  CONSTRAINT chk_edu_audit_previous_object_key
    CHECK (
      previous_object_key IS NULL
      OR (
        previous_object_key ~ '^educational-files/(pdf|docx|image)/[a-z0-9_-]{1,32}/[0-9]{4}-(0[1-9]|1[0-2])/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[A-Za-z0-9._-]+\.(pdf|docx|png|jpg|jpeg|webp|gif)$'
        AND pg_catalog.strpos(previous_object_key, '..') = 0
        AND pg_catalog.strpos(previous_object_key, pg_catalog.chr(92)) = 0
        AND previous_object_key !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT chk_edu_audit_new_object_key
    CHECK (
      new_object_key IS NULL
      OR (
        new_object_key ~ '^educational-files/(pdf|docx|image)/[a-z0-9_-]{1,32}/[0-9]{4}-(0[1-9]|1[0-2])/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[A-Za-z0-9._-]+\.(pdf|docx|png|jpg|jpeg|webp|gif)$'
        AND pg_catalog.strpos(new_object_key, '..') = 0
        AND pg_catalog.strpos(new_object_key, pg_catalog.chr(92)) = 0
        AND new_object_key !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT chk_edu_audit_metadata_object
    CHECK (
      pg_catalog.jsonb_typeof(metadata) = 'object'
      AND pg_catalog.octet_length(metadata::pg_catalog.text) <= 16384
    )
);

-- ============================================================================
-- 4. INDEXES
-- ============================================================================
CREATE INDEX idx_edu_files_classification
  ON public.educational_files (subject_name, chapter_name, lecture_name, topic);

CREATE INDEX idx_edu_files_ids
  ON public.educational_files (subject_id, chapter_id, lesson_id);

CREATE INDEX idx_edu_files_category_visibility
  ON public.educational_files (file_category, visibility, created_at DESC);

CREATE INDEX idx_edu_files_uploader
  ON public.educational_files (uploaded_by_uid, created_at DESC);

CREATE INDEX idx_edu_files_sha256
  ON public.educational_files (checksum_sha256);

CREATE INDEX idx_edu_files_preview_queue
  ON public.educational_files (preview_status, created_at ASC)
  WHERE preview_status IN ('pending', 'processing', 'failed');

CREATE INDEX idx_edu_file_audit_file_id
  ON public.educational_file_audit_logs (file_id, created_at DESC);

CREATE INDEX idx_edu_file_audit_actor_action
  ON public.educational_file_audit_logs (actor_uid, action, created_at DESC);

-- ============================================================================
-- 5. HELPER & TRIGGER FUNCTIONS (self-contained, fixed safe search_path)
-- ============================================================================

-- Safe public JSON projection matching server/routes/educationalFiles.ts
-- PUBLIC_FILE_COLUMN_LIST + non-sensitive preview metadata.
-- Intentionally EXCLUDES r2_bucket, r2_object_key, r2_etag,
-- uploaded_by_supabase_id, updated_by_uid, and preview_object_prefix.
CREATE FUNCTION public.edu_file_public_projection(p_row public.educational_files)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT pg_catalog.jsonb_build_object(
    'id', p_row.id,
    'title', p_row.title,
    'description', p_row.description,
    'subject_id', p_row.subject_id,
    'subject_name', p_row.subject_name,
    'chapter_id', p_row.chapter_id,
    'chapter_name', p_row.chapter_name,
    'unit_id', p_row.unit_id,
    'lesson_id', p_row.lesson_id,
    'lecture_name', p_row.lecture_name,
    'topic', p_row.topic,
    'source_type', p_row.source_type,
    'source_name', p_row.source_name,
    'original_filename', p_row.original_filename,
    'sanitized_filename', p_row.sanitized_filename,
    'page_number', p_row.page_number,
    'page_range', p_row.page_range,
    'file_category', p_row.file_category,
    'file_extension', p_row.file_extension,
    'mime_type', p_row.mime_type,
    'size_bytes', p_row.size_bytes,
    'checksum_sha256', p_row.checksum_sha256,
    'integrity_verified', p_row.integrity_verified,
    'storage_provider', p_row.storage_provider,
    'is_private', p_row.is_private,
    'visibility', p_row.visibility,
    'version', p_row.version,
    'replaced_at', p_row.replaced_at,
    'uploaded_by_uid', p_row.uploaded_by_uid,
    'uploader_name', p_row.uploader_name,
    'uploader_role', p_row.uploader_role,
    'preview_status', p_row.preview_status,
    'preview_page_count', p_row.preview_page_count,
    'preview_version', p_row.preview_version,
    'preview_generated_at', p_row.preview_generated_at,
    'preview_error_code', p_row.preview_error_code,
    'created_at', p_row.created_at,
    'updated_at', p_row.updated_at
  );
$$;

-- Enforces updated_at maintenance, immutable ownership/storage privacy fields,
-- and strict version/preview coupling whenever original object identity changes.
CREATE FUNCTION public.edu_files_before_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_object_changed boolean;
BEGIN
  -- Always maintain updated_at on every update
  NEW.updated_at := pg_catalog.now();

  -- Immutable identity, creation, ownership & privacy fields
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: id';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: created_at';
  END IF;
  IF NEW.uploaded_by_uid IS DISTINCT FROM OLD.uploaded_by_uid THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: uploaded_by_uid';
  END IF;
  IF NEW.uploaded_by_supabase_id IS DISTINCT FROM OLD.uploaded_by_supabase_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: uploaded_by_supabase_id';
  END IF;
  IF NEW.uploader_role IS DISTINCT FROM OLD.uploader_role THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: uploader_role';
  END IF;
  IF NEW.uploader_name IS DISTINCT FROM OLD.uploader_name THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: uploader_name';
  END IF;
  IF NEW.storage_provider IS DISTINCT FROM OLD.storage_provider THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_IMMUTABLE_FIELD: storage_provider';
  END IF;
  IF NEW.is_private IS DISTINCT FROM OLD.is_private OR NEW.is_private IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_MUST_REMAIN_PRIVATE';
  END IF;

  -- Detect whether original stored object or file identity changed
  v_object_changed := (
    NEW.r2_bucket IS DISTINCT FROM OLD.r2_bucket
    OR NEW.r2_object_key IS DISTINCT FROM OLD.r2_object_key
    OR NEW.r2_etag IS DISTINCT FROM OLD.r2_etag
    OR NEW.checksum_sha256 IS DISTINCT FROM OLD.checksum_sha256
    OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes
    OR NEW.file_category IS DISTINCT FROM OLD.file_category
    OR NEW.file_extension IS DISTINCT FROM OLD.file_extension
    OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
    OR NEW.integrity_verified IS DISTINCT FROM OLD.integrity_verified
    OR NEW.original_filename IS DISTINCT FROM OLD.original_filename
    OR NEW.sanitized_filename IS DISTINCT FROM OLD.sanitized_filename
  );

  IF v_object_changed THEN
    -- Replacement MUST point to a brand-new R2 object key and stay integrity-verified
    IF NEW.r2_object_key IS NOT DISTINCT FROM OLD.r2_object_key THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_REPLACE_REQUIRES_NEW_OBJECT_KEY';
    END IF;
    IF NEW.integrity_verified IS NOT TRUE THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_INTEGRITY_REQUIRED';
    END IF;
    IF NEW.version IS DISTINCT FROM (OLD.version + 1) THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_VERSION_MUST_INCREMENT_BY_ONE';
    END IF;
    IF NEW.replaced_at IS NULL OR NEW.replaced_at IS NOT DISTINCT FROM OLD.replaced_at THEN
      NEW.replaced_at := pg_catalog.now();
    END IF;

    -- Prevent stale previews from carrying over across file replacements
    IF NEW.preview_status = 'ready' AND NEW.preview_version IS DISTINCT FROM NEW.version THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_STALE_PREVIEW_REJECTED';
    END IF;
    IF NEW.preview_status = 'processing' THEN
      NEW.preview_version := NEW.version;
      NEW.preview_page_count := NULL;
      NEW.preview_object_prefix := NULL;
      NEW.preview_generated_at := NULL;
      NEW.preview_error_code := NULL;
    ELSIF NEW.preview_status = 'failed' THEN
      -- Reset ALL preview metadata on replacement, including previous failed state
      NEW.preview_status := CASE
        WHEN NEW.file_category = 'docx' THEN 'unsupported'
        ELSE 'pending'
      END;
      NEW.preview_version := NULL;
      NEW.preview_page_count := NULL;
      NEW.preview_object_prefix := NULL;
      NEW.preview_generated_at := NULL;
      NEW.preview_error_code := NULL;
    ELSIF NEW.preview_status IN ('pending', 'unsupported') THEN
      NEW.preview_version := NULL;
      NEW.preview_page_count := NULL;
      NEW.preview_object_prefix := NULL;
      NEW.preview_generated_at := NULL;
      NEW.preview_error_code := NULL;
    END IF;
  ELSE
    -- Metadata-only or preview-state updates MUST NOT alter version or replaced_at
    IF NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_VERSION_IMMUTABLE_WITHOUT_REPLACE';
    END IF;
    IF NEW.replaced_at IS DISTINCT FROM OLD.replaced_at THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'EDU_FILE_REPLACED_AT_IMMUTABLE_WITHOUT_REPLACE';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Blocks UPDATE, DELETE, and TRUNCATE on audit logs (including service_role)
CREATE FUNCTION public.edu_files_audit_prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '42501',
    MESSAGE = 'EDU_FILE_AUDIT_IMMUTABLE: educational_file_audit_logs is append-only; ' || TG_OP || ' is prohibited.';
END;
$$;

CREATE TRIGGER trg_educational_files_before_update_guard
  BEFORE UPDATE ON public.educational_files
  FOR EACH ROW EXECUTE FUNCTION public.edu_files_before_update_guard();

CREATE TRIGGER trg_educational_file_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON public.educational_file_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.edu_files_audit_prevent_mutation();

CREATE TRIGGER trg_educational_file_audit_no_truncate
  BEFORE TRUNCATE ON public.educational_file_audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.edu_files_audit_prevent_mutation();

-- ============================================================================
-- 6. ATOMIC SECURITY DEFINER RPCs (service_role ONLY)
--    Each mutation and its audit record commit atomically in one transaction.
-- ============================================================================

-- 6a. Create educational file + UPLOAD audit record atomically.
--     Returns safe public JSON projection (no R2 coordinates or internal IDs).
CREATE FUNCTION public.edu_file_create_with_audit(
  p_title text,
  p_description text,
  p_subject_id text,
  p_subject_name text,
  p_chapter_id text,
  p_chapter_name text,
  p_unit_id text,
  p_lesson_id text,
  p_lecture_name text,
  p_topic text,
  p_source_type text,
  p_source_name text,
  p_original_filename text,
  p_sanitized_filename text,
  p_page_number integer,
  p_page_range text,
  p_file_category text,
  p_file_extension text,
  p_mime_type text,
  p_size_bytes bigint,
  p_checksum_sha256 text,
  p_integrity_verified boolean,
  p_r2_bucket text,
  p_r2_object_key text,
  p_r2_etag text,
  p_visibility text,
  p_actor_uid text,
  p_actor_role text,
  p_uploader_name text DEFAULT NULL,
  p_uploaded_by_supabase_id uuid DEFAULT NULL,
  p_audit_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_row public.educational_files%ROWTYPE;
  v_initial_preview_status text;
  v_meta jsonb;
BEGIN
  IF p_actor_uid IS NULL OR p_actor_uid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_ACTOR_UID';
  END IF;
  IF p_actor_role IS NULL OR p_actor_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN_ACTOR_ROLE';
  END IF;
  IF p_integrity_verified IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INTEGRITY_REQUIRED';
  END IF;
  IF p_visibility IS NULL OR p_visibility NOT IN ('private', 'published', 'archived') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_VISIBILITY';
  END IF;

  v_meta := pg_catalog.coalesce(p_audit_metadata, '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_meta) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_AUDIT_METADATA';
  END IF;
  IF pg_catalog.octet_length(v_meta::pg_catalog.text) > 16384 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_AUDIT_METADATA_TOO_LARGE';
  END IF;

  v_initial_preview_status := CASE
    WHEN p_file_category = 'docx' THEN 'unsupported'
    ELSE 'pending'
  END;

  INSERT INTO public.educational_files (
    title, description,
    subject_id, subject_name, chapter_id, chapter_name, unit_id, lesson_id, lecture_name, topic,
    source_type, source_name, original_filename, sanitized_filename, page_number, page_range,
    file_category, file_extension, mime_type, size_bytes, checksum_sha256, integrity_verified,
    storage_provider, r2_bucket, r2_object_key, r2_etag, is_private,
    visibility, version, replaced_at,
    uploaded_by_uid, uploaded_by_supabase_id, uploader_name, uploader_role, updated_by_uid,
    preview_status, preview_page_count, preview_version, preview_object_prefix, preview_generated_at, preview_error_code
  ) VALUES (
    p_title, p_description,
    p_subject_id, p_subject_name, p_chapter_id, p_chapter_name, p_unit_id, p_lesson_id, p_lecture_name, p_topic,
    p_source_type, p_source_name, p_original_filename, p_sanitized_filename, p_page_number, p_page_range,
    p_file_category, p_file_extension, p_mime_type, p_size_bytes, p_checksum_sha256, TRUE,
    'cloudflare_r2', p_r2_bucket, p_r2_object_key, p_r2_etag, TRUE,
    p_visibility, 1, NULL,
    p_actor_uid, p_uploaded_by_supabase_id, p_uploader_name, p_actor_role, p_actor_uid,
    v_initial_preview_status, NULL, NULL, NULL, NULL, NULL
  )
  RETURNING * INTO v_row;

  INSERT INTO public.educational_file_audit_logs (
    file_id, file_version, action, actor_uid, actor_role, previous_object_key, new_object_key, metadata
  ) VALUES (
    v_row.id,
    v_row.version,
    'UPLOAD',
    p_actor_uid,
    p_actor_role,
    NULL,
    v_row.r2_object_key,
    v_meta || pg_catalog.jsonb_build_object(
      'version', v_row.version,
      'sha256', v_row.checksum_sha256,
      'sizeBytes', v_row.size_bytes,
      'originalFileName', v_row.original_filename
    )
  );

  RETURN public.edu_file_public_projection(v_row);
END;
$$;

-- 6b. Replace educational file + REPLACE audit record atomically with optimistic locking.
--     NOTE: returned JSON contains 'previous_object_key' STRICTLY for server-side
--     R2 orphan cleanup; Express MUST strip it before sending any HTTP response.
CREATE FUNCTION public.edu_file_replace_with_audit(
  p_file_id uuid,
  p_expected_version integer,
  p_title text,
  p_description text,
  p_subject_id text,
  p_subject_name text,
  p_chapter_id text,
  p_chapter_name text,
  p_unit_id text,
  p_lesson_id text,
  p_lecture_name text,
  p_topic text,
  p_source_type text,
  p_source_name text,
  p_original_filename text,
  p_sanitized_filename text,
  p_page_number integer,
  p_page_range text,
  p_file_category text,
  p_file_extension text,
  p_mime_type text,
  p_size_bytes bigint,
  p_checksum_sha256 text,
  p_integrity_verified boolean,
  p_r2_bucket text,
  p_r2_object_key text,
  p_r2_etag text,
  p_visibility text,
  p_actor_uid text,
  p_actor_role text,
  p_audit_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.educational_files%ROWTYPE;
  v_updated public.educational_files%ROWTYPE;
  v_next_preview_status text;
  v_meta jsonb;
BEGIN
  IF p_file_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_FILE_ID';
  END IF;
  IF p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_EXPECTED_VERSION';
  END IF;
  IF p_actor_uid IS NULL OR p_actor_uid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_ACTOR_UID';
  END IF;
  IF p_actor_role IS NULL OR p_actor_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN_ACTOR_ROLE';
  END IF;
  IF p_integrity_verified IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INTEGRITY_REQUIRED';
  END IF;
  IF p_visibility IS NULL OR p_visibility NOT IN ('private', 'published', 'archived') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_VISIBILITY';
  END IF;

  v_meta := pg_catalog.coalesce(p_audit_metadata, '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_meta) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_AUDIT_METADATA';
  END IF;
  IF pg_catalog.octet_length(v_meta::pg_catalog.text) > 16384 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_AUDIT_METADATA_TOO_LARGE';
  END IF;

  SELECT * INTO v_existing
    FROM public.educational_files
   WHERE id = p_file_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'EDU_FILE_NOT_FOUND';
  END IF;

  IF p_actor_role = 'teacher' AND v_existing.uploaded_by_uid <> p_actor_uid THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN';
  END IF;

  IF v_existing.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'EDU_FILE_VERSION_CONFLICT';
  END IF;

  IF p_r2_object_key IS NULL OR p_r2_object_key IS NOT DISTINCT FROM v_existing.r2_object_key THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_REPLACE_REQUIRES_NEW_OBJECT_KEY';
  END IF;

  v_next_preview_status := CASE
    WHEN p_file_category = 'docx' THEN 'unsupported'
    ELSE 'pending'
  END;

  UPDATE public.educational_files
     SET title = p_title,
         description = p_description,
         subject_id = p_subject_id,
         subject_name = p_subject_name,
         chapter_id = p_chapter_id,
         chapter_name = p_chapter_name,
         unit_id = p_unit_id,
         lesson_id = p_lesson_id,
         lecture_name = p_lecture_name,
         topic = p_topic,
         source_type = p_source_type,
         source_name = p_source_name,
         original_filename = p_original_filename,
         sanitized_filename = p_sanitized_filename,
         page_number = p_page_number,
         page_range = p_page_range,
         file_category = p_file_category,
         file_extension = p_file_extension,
         mime_type = p_mime_type,
         size_bytes = p_size_bytes,
         checksum_sha256 = p_checksum_sha256,
         integrity_verified = TRUE,
         r2_bucket = p_r2_bucket,
         r2_object_key = p_r2_object_key,
         r2_etag = p_r2_etag,
         visibility = p_visibility,
         version = v_existing.version + 1,
         replaced_at = pg_catalog.now(),
         updated_by_uid = p_actor_uid,
         preview_status = v_next_preview_status,
         preview_page_count = NULL,
         preview_version = NULL,
         preview_object_prefix = NULL,
         preview_generated_at = NULL,
         preview_error_code = NULL
   WHERE id = p_file_id
   RETURNING * INTO v_updated;

  INSERT INTO public.educational_file_audit_logs (
    file_id, file_version, action, actor_uid, actor_role, previous_object_key, new_object_key, metadata
  ) VALUES (
    v_updated.id,
    v_updated.version,
    'REPLACE',
    p_actor_uid,
    p_actor_role,
    v_existing.r2_object_key,
    v_updated.r2_object_key,
    v_meta || pg_catalog.jsonb_build_object(
      'version', v_updated.version,
      'previousVersion', v_existing.version,
      'sha256', v_updated.checksum_sha256,
      'sizeBytes', v_updated.size_bytes,
      'originalFileName', v_updated.original_filename
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'file', public.edu_file_public_projection(v_updated),
    'previous_object_key', v_existing.r2_object_key
  );
END;
$$;

-- 6c. Update allowlisted metadata + UPDATE_METADATA audit record atomically.
--     Rejects unknown/forbidden keys and returns only safe public projection.
CREATE FUNCTION public.edu_file_update_metadata_with_audit(
  p_file_id uuid,
  p_patch jsonb,
  p_actor_uid text,
  p_actor_role text,
  p_expected_version integer DEFAULT NULL,
  p_audit_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.educational_files%ROWTYPE;
  v_updated public.educational_files%ROWTYPE;
  v_bad_key text;
  v_updated_fields jsonb;
  v_meta jsonb;
  v_page_number integer;
BEGIN
  IF p_file_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_FILE_ID';
  END IF;
  IF p_expected_version IS NOT NULL AND p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_EXPECTED_VERSION';
  END IF;
  IF p_actor_uid IS NULL OR p_actor_uid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_ACTOR_UID';
  END IF;
  IF p_actor_role IS NULL OR p_actor_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN_ACTOR_ROLE';
  END IF;
  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH';
  END IF;

  v_meta := pg_catalog.coalesce(p_audit_metadata, '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_meta) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_AUDIT_METADATA';
  END IF;
  IF pg_catalog.octet_length(v_meta::pg_catalog.text) > 16384 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_AUDIT_METADATA_TOO_LARGE';
  END IF;

  -- Strictly reject any field outside the permitted metadata allowlist
  SELECT k.key
    INTO v_bad_key
    FROM pg_catalog.jsonb_object_keys(p_patch) AS k(key)
   WHERE k.key NOT IN (
     'title', 'description',
     'subject_id', 'subject_name',
     'chapter_id', 'chapter_name',
     'unit_id', 'lesson_id', 'lecture_name', 'topic',
     'source_type', 'source_name',
     'page_number', 'page_range',
     'visibility'
   )
   LIMIT 1;

  IF v_bad_key IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_FORBIDDEN_PATCH_FIELD: ' || v_bad_key;
  END IF;

  SELECT pg_catalog.coalesce(pg_catalog.jsonb_agg(k.key ORDER BY k.key), '[]'::jsonb)
    INTO v_updated_fields
    FROM pg_catalog.jsonb_object_keys(p_patch) AS k(key);

  IF pg_catalog.jsonb_array_length(v_updated_fields) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_EMPTY_PATCH';
  END IF;

  -- Type checks before casting any patch property
  IF (p_patch ? 'title') AND pg_catalog.jsonb_typeof(p_patch->'title') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: title';
  END IF;
  IF (p_patch ? 'description') AND pg_catalog.jsonb_typeof(p_patch->'description') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: description';
  END IF;
  IF (p_patch ? 'subject_id') AND pg_catalog.jsonb_typeof(p_patch->'subject_id') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: subject_id';
  END IF;
  IF (p_patch ? 'subject_name') AND pg_catalog.jsonb_typeof(p_patch->'subject_name') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: subject_name';
  END IF;
  IF (p_patch ? 'chapter_id') AND pg_catalog.jsonb_typeof(p_patch->'chapter_id') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: chapter_id';
  END IF;
  IF (p_patch ? 'chapter_name') AND pg_catalog.jsonb_typeof(p_patch->'chapter_name') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: chapter_name';
  END IF;
  IF (p_patch ? 'unit_id') AND pg_catalog.jsonb_typeof(p_patch->'unit_id') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: unit_id';
  END IF;
  IF (p_patch ? 'lesson_id') AND pg_catalog.jsonb_typeof(p_patch->'lesson_id') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: lesson_id';
  END IF;
  IF (p_patch ? 'lecture_name') AND pg_catalog.jsonb_typeof(p_patch->'lecture_name') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: lecture_name';
  END IF;
  IF (p_patch ? 'topic') AND pg_catalog.jsonb_typeof(p_patch->'topic') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: topic';
  END IF;
  IF (p_patch ? 'source_type') AND pg_catalog.jsonb_typeof(p_patch->'source_type') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: source_type';
  END IF;
  IF (p_patch ? 'source_name') AND pg_catalog.jsonb_typeof(p_patch->'source_name') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: source_name';
  END IF;
  IF (p_patch ? 'page_range') AND pg_catalog.jsonb_typeof(p_patch->'page_range') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: page_range';
  END IF;
  IF (p_patch ? 'visibility') AND pg_catalog.jsonb_typeof(p_patch->'visibility') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: visibility';
  END IF;

  IF p_patch ? 'page_number' THEN
    IF pg_catalog.jsonb_typeof(p_patch->'page_number') = 'null' THEN
      v_page_number := NULL;
    ELSIF pg_catalog.jsonb_typeof(p_patch->'page_number') = 'number'
      AND (p_patch->>'page_number') ~ '^[0-9]{1,5}$' THEN
      v_page_number := (p_patch->>'page_number')::integer;
    ELSE
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_PATCH_TYPE: page_number';
    END IF;
  END IF;

  SELECT * INTO v_existing
    FROM public.educational_files
   WHERE id = p_file_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'EDU_FILE_NOT_FOUND';
  END IF;

  IF p_actor_role = 'teacher' AND v_existing.uploaded_by_uid <> p_actor_uid THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN';
  END IF;

  IF p_expected_version IS NOT NULL AND v_existing.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'EDU_FILE_VERSION_CONFLICT';
  END IF;

  UPDATE public.educational_files
     SET title        = CASE WHEN p_patch ? 'title'        THEN p_patch->>'title'        ELSE title END,
         description  = CASE WHEN p_patch ? 'description'  THEN p_patch->>'description'  ELSE description END,
         subject_id   = CASE WHEN p_patch ? 'subject_id'   THEN p_patch->>'subject_id'   ELSE subject_id END,
         subject_name = CASE WHEN p_patch ? 'subject_name' THEN p_patch->>'subject_name' ELSE subject_name END,
         chapter_id   = CASE WHEN p_patch ? 'chapter_id'   THEN p_patch->>'chapter_id'   ELSE chapter_id END,
         chapter_name = CASE WHEN p_patch ? 'chapter_name' THEN p_patch->>'chapter_name' ELSE chapter_name END,
         unit_id      = CASE WHEN p_patch ? 'unit_id'      THEN p_patch->>'unit_id'      ELSE unit_id END,
         lesson_id    = CASE WHEN p_patch ? 'lesson_id'    THEN p_patch->>'lesson_id'    ELSE lesson_id END,
         lecture_name = CASE WHEN p_patch ? 'lecture_name' THEN p_patch->>'lecture_name' ELSE lecture_name END,
         topic        = CASE WHEN p_patch ? 'topic'        THEN p_patch->>'topic'        ELSE topic END,
         source_type  = CASE WHEN p_patch ? 'source_type'  THEN p_patch->>'source_type'  ELSE source_type END,
         source_name  = CASE WHEN p_patch ? 'source_name'  THEN p_patch->>'source_name'  ELSE source_name END,
         page_number  = CASE WHEN p_patch ? 'page_number'  THEN v_page_number            ELSE page_number END,
         page_range   = CASE WHEN p_patch ? 'page_range'   THEN p_patch->>'page_range'   ELSE page_range END,
         visibility   = CASE WHEN p_patch ? 'visibility'   THEN p_patch->>'visibility'   ELSE visibility END,
         updated_by_uid = p_actor_uid
   WHERE id = p_file_id
   RETURNING * INTO v_updated;

  INSERT INTO public.educational_file_audit_logs (
    file_id, file_version, action, actor_uid, actor_role, previous_object_key, new_object_key, metadata
  ) VALUES (
    v_updated.id,
    v_updated.version,
    'UPDATE_METADATA',
    p_actor_uid,
    p_actor_role,
    NULL,
    NULL,
    v_meta || pg_catalog.jsonb_build_object('updatedFields', v_updated_fields)
  );

  RETURN public.edu_file_public_projection(v_updated);
END;
$$;

-- 6d. Delete catalog row + DELETE audit record atomically (retaining audit history).
--     NOTE: returned JSON contains 'previous_object_key' STRICTLY for server-side
--     post-commit R2 deletion; Express MUST strip it before sending any HTTP response.
CREATE FUNCTION public.edu_file_delete_with_audit(
  p_file_id uuid,
  p_actor_uid text,
  p_actor_role text,
  p_expected_version integer DEFAULT NULL,
  p_audit_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.educational_files%ROWTYPE;
  v_meta jsonb;
BEGIN
  IF p_file_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_FILE_ID';
  END IF;
  IF p_expected_version IS NOT NULL AND p_expected_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_EXPECTED_VERSION';
  END IF;
  IF p_actor_uid IS NULL OR p_actor_uid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_ACTOR_UID';
  END IF;
  IF p_actor_role IS NULL OR p_actor_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN_ACTOR_ROLE';
  END IF;

  v_meta := pg_catalog.coalesce(p_audit_metadata, '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_meta) <> 'object' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_INVALID_AUDIT_METADATA';
  END IF;
  IF pg_catalog.octet_length(v_meta::pg_catalog.text) > 16384 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'EDU_FILE_AUDIT_METADATA_TOO_LARGE';
  END IF;

  SELECT * INTO v_existing
    FROM public.educational_files
   WHERE id = p_file_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'EDU_FILE_NOT_FOUND';
  END IF;

  IF p_actor_role = 'teacher' AND v_existing.uploaded_by_uid <> p_actor_uid THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EDU_FILE_FORBIDDEN';
  END IF;

  IF p_expected_version IS NOT NULL AND v_existing.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'EDU_FILE_VERSION_CONFLICT';
  END IF;

  DELETE FROM public.educational_files
   WHERE id = p_file_id;

  -- Audit row persists after catalog deletion because file_id has NO foreign key.
  INSERT INTO public.educational_file_audit_logs (
    file_id, file_version, action, actor_uid, actor_role, previous_object_key, new_object_key, metadata
  ) VALUES (
    v_existing.id,
    v_existing.version,
    'DELETE',
    p_actor_uid,
    p_actor_role,
    v_existing.r2_object_key,
    NULL,
    v_meta || pg_catalog.jsonb_build_object(
      'originalFileName', v_existing.original_filename,
      'title', v_existing.title,
      'version', v_existing.version
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'deleted', TRUE,
    'id', v_existing.id,
    'previous_version', v_existing.version,
    'previous_object_key', v_existing.r2_object_key
  );
END;
$$;

-- ============================================================================
-- 7. ROW LEVEL SECURITY & LEAST-PRIVILEGE GRANTS
--    Zero client-access policies on both tables.
--    Note: Supabase service_role bypasses RLS; Express MUST enforce Firebase
--    identity and role authorization on every request.
-- ============================================================================
ALTER TABLE public.educational_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educational_file_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.educational_files FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.educational_file_audit_logs FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.educational_files TO service_role;
GRANT SELECT, INSERT ON TABLE public.educational_file_audit_logs TO service_role;

-- Revoke execution on every helper, trigger function, and RPC from client roles
-- (also revoke direct execution on internal projection helper from service_role)
REVOKE ALL ON FUNCTION public.edu_file_public_projection(public.educational_files) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.edu_files_before_update_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.edu_files_audit_prevent_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.edu_file_create_with_audit(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text,
  integer, text, text, text, text, bigint, text, boolean, text, text, text, text,
  text, text, text, uuid, jsonb
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.edu_file_replace_with_audit(
  uuid, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text,
  integer, text, text, text, text, bigint, text, boolean, text, text, text, text,
  text, text, jsonb
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.edu_file_update_metadata_with_audit(
  uuid, jsonb, text, text, integer, jsonb
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.edu_file_delete_with_audit(
  uuid, text, text, integer, jsonb
) FROM PUBLIC, anon, authenticated;

-- Grant EXECUTE strictly to service_role on the four atomic RPCs only
GRANT EXECUTE ON FUNCTION public.edu_file_create_with_audit(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text,
  integer, text, text, text, text, bigint, text, boolean, text, text, text, text,
  text, text, text, uuid, jsonb
) TO service_role;
GRANT EXECUTE ON FUNCTION public.edu_file_replace_with_audit(
  uuid, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text,
  integer, text, text, text, text, bigint, text, boolean, text, text, text, text,
  text, text, jsonb
) TO service_role;
GRANT EXECUTE ON FUNCTION public.edu_file_update_metadata_with_audit(
  uuid, jsonb, text, text, integer, jsonb
) TO service_role;
GRANT EXECUTE ON FUNCTION public.edu_file_delete_with_audit(
  uuid, text, text, integer, jsonb
) TO service_role;

COMMIT;
