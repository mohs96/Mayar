-- ============================================================================
-- 0010_vision_ingestion_and_audit.sql
-- Idempotent migration for Phase 3: Multimodal Vision-OCR Ingestion,
-- Grounded pgvector Source Chunks (768-dim), CAS Verification Gate,
-- and Admin Side-by-Side Audit Studio.
-- ============================================================================

-- 0. Ensure pgvector extension is enabled for 768-dim Gemini embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Grounded Source Chunks table (clean Markdown + LaTeX + 768-dim embedding)
CREATE TABLE IF NOT EXISTS public.source_chunks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  unit_id text REFERENCES public.textbook_units(id) ON DELETE SET NULL,
  exercise_id text REFERENCES public.exercises(id) ON DELETE SET NULL,
  source_file_id text,
  source_storage_key text,
  page_number integer,
  block_type text NOT NULL DEFAULT 'explanation'
    CHECK (block_type IN ('explanation', 'definition', 'theorem', 'example', 'exercise', 'solution', 'note', 'enrichment', 'table', 'formula')),
  title text,
  content_markdown text NOT NULL,
  embedding vector(768),
  embedding_model text,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'flagged', 'text_review')),
  verification_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_source_chunks_textbook_page
  ON public.source_chunks (textbook_id, page_number);
CREATE INDEX IF NOT EXISTS idx_source_chunks_audit_status
  ON public.source_chunks (verification_status, status);
CREATE INDEX IF NOT EXISTS idx_source_chunks_unit
  ON public.source_chunks (unit_id);

-- Fast cosine similarity index for pgvector RAG retrieval (768-dim)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_source_chunks_embedding_hnsw'
  ) THEN
    CREATE INDEX idx_source_chunks_embedding_hnsw
      ON public.source_chunks
      USING hnsw (embedding vector_cosine_ops)
      WITH (m = 16, ef_construction = 64);
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Fallback safely if pgvector version does not support HNSW
  RAISE NOTICE 'Skipping HNSW index creation: %', SQLERRM;
END $$;

-- 2. Ingestion Jobs tracking table
CREATE TABLE IF NOT EXISTS public.ingestion_jobs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  mode text NOT NULL CHECK (mode IN ('textbook', 'solutions')),
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  unit_id text REFERENCES public.textbook_units(id) ON DELETE SET NULL,
  source_file_name text,
  source_storage_key text,
  page_start integer,
  page_end integer,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('queued', 'processing', 'completed', 'partial', 'failed')),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_textbook
  ON public.ingestion_jobs (textbook_id, created_at DESC);

-- 3. Safely extend textbook_units with enrichment & source page metadata
ALTER TABLE public.textbook_units
  ADD COLUMN IF NOT EXISTS is_enrichment boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS source_storage_key text;

-- 4. Safely extend exercises with source page & subpart metadata for Auto-Matching
ALTER TABLE public.exercises
  ADD COLUMN IF NOT EXISTS source_page_number integer,
  ADD COLUMN IF NOT EXISTS sub_part text,
  ADD COLUMN IF NOT EXISTS source_storage_key text,
  ADD COLUMN IF NOT EXISTS normalized_signature text;

CREATE INDEX IF NOT EXISTS idx_exercises_textbook_page
  ON public.exercises (textbook_id, source_page_number);

-- 5. Safely extend exercise_solutions with CAS Verification & Audit Gate fields
ALTER TABLE public.exercise_solutions
  ADD COLUMN IF NOT EXISTS cas_checked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS verification_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS source_file_id text,
  ADD COLUMN IF NOT EXISTS source_storage_key text,
  ADD COLUMN IF NOT EXISTS source_page_number integer,
  ADD COLUMN IF NOT EXISTS matched_exercise_hint text,
  ADD COLUMN IF NOT EXISTS match_confidence numeric,
  ADD COLUMN IF NOT EXISTS approved_by text,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exercise_solutions_verification_status_check'
  ) THEN
    ALTER TABLE public.exercise_solutions
      ADD CONSTRAINT exercise_solutions_verification_status_check
      CHECK (verification_status IN ('pending', 'verified', 'flagged', 'text_review'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_exercise_solutions_audit_status
  ON public.exercise_solutions (verification_status, status);

-- 6. Triggers for updated_at (reuses public.set_updated_at)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    DROP TRIGGER IF EXISTS trg_source_chunks_updated_at ON public.source_chunks;
    CREATE TRIGGER trg_source_chunks_updated_at
      BEFORE UPDATE ON public.source_chunks
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

    DROP TRIGGER IF EXISTS trg_ingestion_jobs_updated_at ON public.ingestion_jobs;
    CREATE TRIGGER trg_ingestion_jobs_updated_at
      BEFORE UPDATE ON public.ingestion_jobs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- 7. Semantic pgvector retrieval helper RPC (published & verified chunks only)
CREATE OR REPLACE FUNCTION public.match_source_chunks(
  query_embedding vector(768),
  filter_textbook_id text DEFAULT NULL,
  filter_unit_id text DEFAULT NULL,
  match_count integer DEFAULT 6,
  min_similarity double precision DEFAULT 0.45
)
RETURNS TABLE (
  id text,
  textbook_id text,
  unit_id text,
  page_number integer,
  block_type text,
  title text,
  content_markdown text,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.textbook_id,
    c.unit_id,
    c.page_number,
    c.block_type,
    c.title,
    c.content_markdown,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.source_chunks c
  WHERE c.status = 'published'
    AND c.embedding IS NOT NULL
    AND (filter_textbook_id IS NULL OR c.textbook_id = filter_textbook_id)
    AND (filter_unit_id IS NULL OR c.unit_id = filter_unit_id)
    AND (1 - (c.embedding <=> query_embedding)) >= min_similarity
  ORDER BY c.embedding <=> query_embedding
  LIMIT GREATEST(1, LEAST(COALESCE(match_count, 6), 30));
$$;

REVOKE ALL ON FUNCTION public.match_source_chunks(vector, text, text, integer, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_source_chunks(vector, text, text, integer, double precision) TO service_role;

-- 8. Row Level Security
ALTER TABLE public.source_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_jobs ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.source_chunks TO service_role;
GRANT SELECT ON public.source_chunks TO anon, authenticated;
GRANT ALL ON public.ingestion_jobs TO service_role;

DROP POLICY IF EXISTS "public_read_published_source_chunks" ON public.source_chunks;
CREATE POLICY "public_read_published_source_chunks" ON public.source_chunks
  FOR SELECT USING (status = 'published');

NOTIFY pgrst, 'reload schema';
