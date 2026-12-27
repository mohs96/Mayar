-- ============================================================================
-- 0009_universal_academic_curriculum.sql
-- Idempotent migration for Miyar's Multi-Stage, Multi-Subject Universal
-- Academic Hierarchy (preserving all existing columns & tables).
-- ============================================================================

-- 1. Academic Stages (e.g., الابتدائية، المتوسطة، الإعدادية)
CREATE TABLE IF NOT EXISTS public.academic_stages (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  name_en text,
  description text,
  order_index integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Academic Grades (e.g., السادس العلمي، الخامس العلمي)
CREATE TABLE IF NOT EXISTS public.academic_grades (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  stage_id text NOT NULL REFERENCES public.academic_stages(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  name_en text,
  branch text,
  description text,
  order_index integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Safely extend existing public.subjects table
ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS stage_id text REFERENCES public.academic_stages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS grade_id text REFERENCES public.academic_grades(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS domain_profile text NOT NULL DEFAULT 'stem_math',
  ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'subjects_domain_profile_check'
  ) THEN
    ALTER TABLE public.subjects
      ADD CONSTRAINT subjects_domain_profile_check
      CHECK (domain_profile IN ('stem_math', 'stem_physics_chem', 'life_sciences', 'languages_humanities'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subjects_slug_unique
  ON public.subjects (slug)
  WHERE slug IS NOT NULL;

-- 4. Safely extend existing public.textbooks table
ALTER TABLE public.textbooks
  ADD COLUMN IF NOT EXISTS grade_id text REFERENCES public.academic_grades(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edition_label text,
  ADD COLUMN IF NOT EXISTS cover_url text,
  ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- 5. Recursive Textbook Units (chapter -> section -> lesson -> topic)
CREATE TABLE IF NOT EXISTS public.textbook_units (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  parent_unit_id text REFERENCES public.textbook_units(id) ON DELETE CASCADE,
  unit_code text,
  unit_type text NOT NULL DEFAULT 'lesson'
    CHECK (unit_type IN ('chapter', 'section', 'lesson', 'topic')),
  title text NOT NULL,
  summary text,
  page_start integer,
  page_end integer,
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_textbook_units_textbook
  ON public.textbook_units (textbook_id, parent_unit_id, order_index);

-- 6. Problem Sets (تمارين الكتاب، أمثلة محلولة، وزاريات)
CREATE TABLE IF NOT EXISTS public.problem_sets (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  unit_id text NOT NULL REFERENCES public.textbook_units(id) ON DELETE CASCADE,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  title text NOT NULL,
  set_type text NOT NULL DEFAULT 'exercises'
    CHECK (set_type IN ('exercises', 'examples', 'ministerial', 'review', 'quiz')),
  description text,
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_problem_sets_unit
  ON public.problem_sets (unit_id, order_index);

-- 7. Exercises
CREATE TABLE IF NOT EXISTS public.exercises (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  problem_set_id text NOT NULL REFERENCES public.problem_sets(id) ON DELETE CASCADE,
  unit_id text NOT NULL REFERENCES public.textbook_units(id) ON DELETE CASCADE,
  textbook_id text NOT NULL REFERENCES public.textbooks(id) ON DELETE CASCADE,
  exercise_code text,
  title text,
  statement text NOT NULL,
  difficulty text NOT NULL DEFAULT 'medium'
    CHECK (difficulty IN ('easy', 'medium', 'hard', 'very_hard')),
  marks numeric,
  is_ministerial boolean NOT NULL DEFAULT false,
  source_label text,
  source_year integer,
  source_round text,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_exercises_problem_set
  ON public.exercises (problem_set_id, order_index);
CREATE INDEX IF NOT EXISTS idx_exercises_unit
  ON public.exercises (unit_id, order_index);
CREATE INDEX IF NOT EXISTS idx_exercises_textbook
  ON public.exercises (textbook_id);

-- 8. Exercise Solutions (ordered by is_primary DESC, upvotes DESC)
CREATE TABLE IF NOT EXISTS public.exercise_solutions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  exercise_id text NOT NULL REFERENCES public.exercises(id) ON DELETE CASCADE,
  author_label text DEFAULT 'فريق مِعيار العلمي',
  method_title text NOT NULL DEFAULT 'الحل النموذجي',
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  final_answer text,
  common_mistake text,
  is_primary boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT true,
  upvotes integer NOT NULL DEFAULT 0 CHECK (upvotes >= 0),
  downvotes integer NOT NULL DEFAULT 0 CHECK (downvotes >= 0),
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_exercise_solutions_exercise
  ON public.exercise_solutions (exercise_id, is_primary DESC, upvotes DESC);

-- 9. Study Flashcards linked to unit / exercise / textbook
CREATE TABLE IF NOT EXISTS public.study_flashcards (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  unit_id text REFERENCES public.textbook_units(id) ON DELETE CASCADE,
  exercise_id text REFERENCES public.exercises(id) ON DELETE SET NULL,
  textbook_id text REFERENCES public.textbooks(id) ON DELETE CASCADE,
  front_prompt text NOT NULL,
  back_content text NOT NULL,
  back_latex text,
  example text,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_flashcards_unit
  ON public.study_flashcards (unit_id, order_index);
CREATE INDEX IF NOT EXISTS idx_study_flashcards_exercise
  ON public.study_flashcards (exercise_id);

-- 10. updated_at triggers (reuses public.set_updated_at from 0001)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'academic_stages',
    'academic_grades',
    'textbook_units',
    'problem_sets',
    'exercises',
    'exercise_solutions',
    'study_flashcards'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 11. Atomic voting RPC for exercise_solutions
CREATE OR REPLACE FUNCTION public.vote_exercise_solution(
  p_solution_id text,
  p_direction text
)
RETURNS TABLE (solution_id text, upvotes integer, downvotes integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_direction = 'up' THEN
    RETURN QUERY
      UPDATE public.exercise_solutions
      SET upvotes = public.exercise_solutions.upvotes + 1,
          updated_at = now()
      WHERE id = p_solution_id
      RETURNING id, public.exercise_solutions.upvotes, public.exercise_solutions.downvotes;
  ELSIF p_direction = 'down' THEN
    RETURN QUERY
      UPDATE public.exercise_solutions
      SET downvotes = public.exercise_solutions.downvotes + 1,
          updated_at = now()
      WHERE id = p_solution_id
      RETURNING id, public.exercise_solutions.upvotes, public.exercise_solutions.downvotes;
  ELSE
    RAISE EXCEPTION 'INVALID_VOTE_DIRECTION';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.vote_exercise_solution(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vote_exercise_solution(text, text) TO service_role;

-- 12. Row Level Security (public read published/active, service_role/admin full)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'academic_stages',
    'academic_grades',
    'textbook_units',
    'problem_sets',
    'exercises',
    'exercise_solutions',
    'study_flashcards'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role;', tbl);
    EXECUTE format('GRANT SELECT ON public.%I TO anon, authenticated;', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "public_read_active_stages" ON public.academic_stages;
CREATE POLICY "public_read_active_stages" ON public.academic_stages
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "public_read_active_grades" ON public.academic_grades;
CREATE POLICY "public_read_active_grades" ON public.academic_grades
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "public_read_published_units" ON public.textbook_units;
CREATE POLICY "public_read_published_units" ON public.textbook_units
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_published_problem_sets" ON public.problem_sets;
CREATE POLICY "public_read_published_problem_sets" ON public.problem_sets
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_published_exercises" ON public.exercises;
CREATE POLICY "public_read_published_exercises" ON public.exercises
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_published_solutions" ON public.exercise_solutions;
CREATE POLICY "public_read_published_solutions" ON public.exercise_solutions
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "public_read_published_flashcards" ON public.study_flashcards;
CREATE POLICY "public_read_published_flashcards" ON public.study_flashcards
  FOR SELECT USING (status = 'published');

-- Ensure PostgREST refreshes schema cache immediately
NOTIFY pgrst, 'reload schema';
