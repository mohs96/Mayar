-- ============================================================================
-- 0002_curriculum_and_questions.sql
-- Idempotent schema for Iraqi 6th Grade Scientific Math curriculum tables,
-- textbooks, question bank, and separated answer keys (teacher/admin only).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.subjects (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title text NOT NULL,
  grade_level text NOT NULL DEFAULT 'السادس الإعدادي العلمي',
  branch text NOT NULL DEFAULT 'scientific',
  description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chapters (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  subject_id text REFERENCES public.subjects(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  order_index integer NOT NULL DEFAULT 1,
  cover_image text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.units (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  chapter_id text NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
  subject_id text REFERENCES public.subjects(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lessons (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  unit_id text REFERENCES public.units(id) ON DELETE CASCADE,
  chapter_id text NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
  subject_id text REFERENCES public.subjects(id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text,
  content_markdown text,
  formulas jsonb NOT NULL DEFAULT '[]'::jsonb,
  worked_examples jsonb NOT NULL DEFAULT '[]'::jsonb,
  common_mistakes jsonb NOT NULL DEFAULT '[]'::jsonb,
  order_index integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.textbooks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  subject_id text REFERENCES public.subjects(id) ON DELETE SET NULL,
  title text NOT NULL,
  edition_year integer,
  storage_bucket text,
  storage_path text,
  public_url text,
  file_size_bytes bigint,
  page_count integer,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Publicly readable question stems (answer keys separated below)
CREATE TABLE IF NOT EXISTS public.question_bank (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  subject_id text REFERENCES public.subjects(id) ON DELETE SET NULL,
  chapter_id text REFERENCES public.chapters(id) ON DELETE SET NULL,
  unit_id text REFERENCES public.units(id) ON DELETE SET NULL,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  topic text NOT NULL DEFAULT 'عام',
  question_type text NOT NULL DEFAULT 'multiple_choice',
  difficulty text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard', 'very_hard')),
  question_text text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_marks numeric NOT NULL DEFAULT 10,
  is_ministerial boolean NOT NULL DEFAULT false,
  source_year integer,
  source_round text,
  exam_only boolean NOT NULL DEFAULT false,
  requires_paper_upload boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Isolated answer keys (strictly restricted to teacher/admin/server)
CREATE TABLE IF NOT EXISTS public.question_answer_keys (
  question_id text PRIMARY KEY REFERENCES public.question_bank(id) ON DELETE CASCADE,
  correct_answer jsonb,
  accepted_answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  solution_markdown text,
  explanation text,
  hints jsonb NOT NULL DEFAULT '[]'::jsonb,
  rubric_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  common_mistake_guidance jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_subjects_updated_at ON public.subjects;
CREATE TRIGGER trg_subjects_updated_at BEFORE UPDATE ON public.subjects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_chapters_updated_at ON public.chapters;
CREATE TRIGGER trg_chapters_updated_at BEFORE UPDATE ON public.chapters FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_units_updated_at ON public.units;
CREATE TRIGGER trg_units_updated_at BEFORE UPDATE ON public.units FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_lessons_updated_at ON public.lessons;
CREATE TRIGGER trg_lessons_updated_at BEFORE UPDATE ON public.lessons FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_textbooks_updated_at ON public.textbooks;
CREATE TRIGGER trg_textbooks_updated_at BEFORE UPDATE ON public.textbooks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_question_bank_updated_at ON public.question_bank;
CREATE TRIGGER trg_question_bank_updated_at BEFORE UPDATE ON public.question_bank FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_question_answer_keys_updated_at ON public.question_answer_keys;
CREATE TRIGGER trg_question_answer_keys_updated_at BEFORE UPDATE ON public.question_answer_keys FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
