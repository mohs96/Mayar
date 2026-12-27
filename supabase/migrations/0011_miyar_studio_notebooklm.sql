-- ============================================================================
-- 0011_miyar_studio_notebooklm.sql
-- Idempotent migration for Phase 4:
-- Miyar Cortex NotebookLM Studio, 3-Tier Math-Safe Q&A Memory (pgvector 768-dim),
-- Studio Artifact Cache, Student Synthesis Notes Loop, and Mastery Telemetry.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. 3-Tier Math-Safe Q&A Memory (exact hash + pgvector 768-dim + public FAQ)
CREATE TABLE IF NOT EXISTS public.cortex_qa_memory (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  exact_hash text NOT NULL,
  normalized_query text NOT NULL,
  original_query text NOT NULL,
  numeric_symbolic_tokens text[] NOT NULL DEFAULT ARRAY[]::text[],
  textbook_id text REFERENCES public.textbooks(id) ON DELETE CASCADE,
  lesson_id text REFERENCES public.textbook_units(id) ON DELETE SET NULL,
  exercise_id text REFERENCES public.exercises(id) ON DELETE SET NULL,
  domain_profile text NOT NULL DEFAULT 'stem_math',
  answer_markdown text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  cas_checked boolean NOT NULL DEFAULT false,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'flagged', 'text_review')),
  verification_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  embedding vector(768),
  hit_count integer NOT NULL DEFAULT 1 CHECK (hit_count >= 0),
  is_public_brainly_faq boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cortex_qa_memory_hash_scope
  ON public.cortex_qa_memory (exact_hash, COALESCE(lesson_id, ''), COALESCE(textbook_id, ''));
CREATE INDEX IF NOT EXISTS idx_cortex_qa_memory_faq
  ON public.cortex_qa_memory (is_public_brainly_faq, textbook_id, lesson_id, hit_count DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_cortex_qa_memory_embedding_hnsw'
  ) THEN
    CREATE INDEX idx_cortex_qa_memory_embedding_hnsw
      ON public.cortex_qa_memory
      USING hnsw (embedding vector_cosine_ops)
      WITH (m = 16, ef_construction = 64);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Skipping HNSW index on cortex_qa_memory: %', SQLERRM;
END $$;

-- 2. Studio Artifacts Cache (audio overview, mind map, flashcards, study guide)
CREATE TABLE IF NOT EXISTS public.studio_artifacts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  unit_id text REFERENCES public.textbook_units(id) ON DELETE SET NULL,
  artifact_type text NOT NULL
    CHECK (artifact_type IN ('audio_overview', 'mind_map', 'flashcards', 'study_guide')),
  sources_hash text NOT NULL,
  selected_source_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_artifacts_cache_key
  ON public.studio_artifacts (textbook_id, artifact_type, sources_hash);

-- 3. Student Synthesis Notes Loop (pin AI insights -> promote to source matrix)
CREATE TABLE IF NOT EXISTS public.student_synthesis_notes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  unit_id text REFERENCES public.textbook_units(id) ON DELETE SET NULL,
  title text NOT NULL,
  content_markdown text NOT NULL,
  promoted_to_source boolean NOT NULL DEFAULT false,
  embedding vector(768),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_synthesis_notes_user_book
  ON public.student_synthesis_notes (user_id, textbook_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_synthesis_notes_promoted
  ON public.student_synthesis_notes (user_id, textbook_id, promoted_to_source);

-- 4. Student Mastery Telemetry (powers color-coded Mind Map & SRS flashcards)
CREATE TABLE IF NOT EXISTS public.student_mastery_telemetry (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  concept_id text NOT NULL,
  concept_type text NOT NULL DEFAULT 'unit' CHECK (concept_type IN ('unit', 'skill', 'flashcard')),
  mastery_score numeric NOT NULL DEFAULT 0 CHECK (mastery_score >= 0 AND mastery_score <= 100),
  known_count integer NOT NULL DEFAULT 0 CHECK (known_count >= 0),
  review_count integer NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  last_reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_mastery_unique
  ON public.student_mastery_telemetry (user_id, textbook_id, concept_id);

-- 5. Tier 2 Semantic Q&A Memory lookup RPC (similarity >= 0.94 scoped to lesson/textbook)
CREATE OR REPLACE FUNCTION public.match_qa_memory_768(
  query_embedding vector(768),
  filter_lesson_id text DEFAULT NULL,
  filter_textbook_id text DEFAULT NULL,
  min_similarity double precision DEFAULT 0.94,
  match_count integer DEFAULT 5
)
RETURNS TABLE (
  id text,
  exact_hash text,
  normalized_query text,
  original_query text,
  numeric_symbolic_tokens text[],
  answer_markdown text,
  citations jsonb,
  cas_checked boolean,
  verification_status text,
  hit_count integer,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.id,
    m.exact_hash,
    m.normalized_query,
    m.original_query,
    m.numeric_symbolic_tokens,
    m.answer_markdown,
    m.citations,
    m.cas_checked,
    m.verification_status,
    m.hit_count,
    1 - (m.embedding <=> query_embedding) AS similarity
  FROM public.cortex_qa_memory m
  WHERE m.embedding IS NOT NULL
    AND m.verification_status IN ('verified', 'text_review')
    AND (filter_lesson_id IS NULL OR m.lesson_id = filter_lesson_id)
    AND (filter_textbook_id IS NULL OR m.textbook_id = filter_textbook_id)
    AND (1 - (m.embedding <=> query_embedding)) >= min_similarity
  ORDER BY m.embedding <=> query_embedding
  LIMIT GREATEST(1, LEAST(COALESCE(match_count, 5), 10));
$$;

REVOKE ALL ON FUNCTION public.match_qa_memory_768(vector, text, text, double precision, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_qa_memory_768(vector, text, text, double precision, integer) TO service_role;

-- 6. updated_at triggers (reuses public.set_updated_at)
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'cortex_qa_memory',
      'studio_artifacts',
      'student_synthesis_notes',
      'student_mastery_telemetry'
    ]
    LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
        tbl, tbl
      );
    END LOOP;
  END IF;
END $$;

-- 7. Row Level Security
ALTER TABLE public.cortex_qa_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_synthesis_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_mastery_telemetry ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.cortex_qa_memory TO service_role;
GRANT SELECT ON public.cortex_qa_memory TO anon, authenticated;
GRANT ALL ON public.studio_artifacts TO service_role;
GRANT ALL ON public.student_synthesis_notes TO service_role;
GRANT ALL ON public.student_mastery_telemetry TO service_role;

DROP POLICY IF EXISTS "public_read_verified_faqs" ON public.cortex_qa_memory;
CREATE POLICY "public_read_verified_faqs" ON public.cortex_qa_memory
  FOR SELECT USING (is_public_brainly_faq = true AND verification_status IN ('verified', 'text_review'));

NOTIFY pgrst, 'reload schema';
