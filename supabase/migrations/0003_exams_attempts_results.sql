-- ============================================================================
-- 0003_exams_attempts_results.sql
-- Idempotent schema for exams, exam questions, student attempts, answers,
-- official student results, performance stats, and mistake notebooks.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.exams (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title text NOT NULL,
  description text,
  subject_id text REFERENCES public.subjects(id) ON DELETE SET NULL,
  chapter_id text REFERENCES public.chapters(id) ON DELETE SET NULL,
  teacher_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  exam_type text NOT NULL DEFAULT 'chapter_quiz',
  duration_minutes integer NOT NULL DEFAULT 60,
  total_marks numeric NOT NULL DEFAULT 100,
  passing_score numeric NOT NULL DEFAULT 50,
  allow_retake boolean NOT NULL DEFAULT false,
  max_attempts integer NOT NULL DEFAULT 1,
  show_result_timing text NOT NULL DEFAULT 'immediate' CHECK (show_result_timing IN ('immediate', 'after_teacher_approval', 'after_close')),
  show_correct_answers boolean NOT NULL DEFAULT false,
  start_at timestamptz,
  end_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.exam_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.question_bank(id) ON DELETE CASCADE,
  order_index integer NOT NULL DEFAULT 1,
  marks numeric NOT NULL DEFAULT 10,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL DEFAULT 1,
  variant_code text DEFAULT 'A',
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'graded')),
  grading_status text NOT NULL DEFAULT 'PENDING_TEACHER' CHECK (grading_status IN ('PENDING_TEACHER', 'AUTO_GRADED', 'PARTIALLY_GRADED', 'FULLY_GRADED')),
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  last_heartbeat_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0,
  current_question_index integer NOT NULL DEFAULT 0,
  marked_for_review jsonb NOT NULL DEFAULT '[]'::jsonb,
  answered_questions integer NOT NULL DEFAULT 0,
  correct_answers integer NOT NULL DEFAULT 0,
  wrong_answers integer NOT NULL DEFAULT 0,
  skipped_questions integer NOT NULL DEFAULT 0,
  earned_marks numeric NOT NULL DEFAULT 0,
  total_marks numeric NOT NULL DEFAULT 100,
  percentage numeric NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  teacher_notes text,
  graded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.question_bank(id) ON DELETE CASCADE,
  selected_answer jsonb,
  text_answer text,
  matching_answer jsonb,
  ordering_answer jsonb,
  paper_image_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_correct boolean,
  earned_marks numeric NOT NULL DEFAULT 0,
  max_marks numeric NOT NULL DEFAULT 0,
  grading_status text NOT NULL DEFAULT 'PENDING_TEACHER' CHECK (grading_status IN ('PENDING_TEACHER', 'AUTO_GRADED', 'TEACHER_GRADED')),
  teacher_feedback text,
  ai_suggested_marks numeric,
  ai_feedback text,
  time_spent_seconds integer NOT NULL DEFAULT 0,
  graded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, question_id)
);

-- Published official student results summary
CREATE TABLE IF NOT EXISTS public.student_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL UNIQUE REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  earned_marks numeric NOT NULL DEFAULT 0,
  total_marks numeric NOT NULL DEFAULT 100,
  percentage numeric NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_stats (
  student_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  questions_answered integer NOT NULL DEFAULT 0,
  correct_answers integer NOT NULL DEFAULT 0,
  wrong_answers integer NOT NULL DEFAULT 0,
  success_rate numeric NOT NULL DEFAULT 0,
  time_spent_seconds bigint NOT NULL DEFAULT 0,
  weak_topics jsonb NOT NULL DEFAULT '{}'::jsonb,
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  last_study_date timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_mistakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id text REFERENCES public.question_bank(id) ON DELETE SET NULL,
  topic text NOT NULL DEFAULT 'عام',
  user_answer jsonb,
  correct_answer jsonb,
  mistake_category text NOT NULL DEFAULT 'Conceptual',
  diagnosis text,
  remediation text,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_exams_updated_at ON public.exams;
CREATE TRIGGER trg_exams_updated_at BEFORE UPDATE ON public.exams FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_exam_attempts_updated_at ON public.exam_attempts;
CREATE TRIGGER trg_exam_attempts_updated_at BEFORE UPDATE ON public.exam_attempts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_student_answers_updated_at ON public.student_answers;
CREATE TRIGGER trg_student_answers_updated_at BEFORE UPDATE ON public.student_answers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_student_results_updated_at ON public.student_results;
CREATE TRIGGER trg_student_results_updated_at BEFORE UPDATE ON public.student_results FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_student_stats_updated_at ON public.student_stats;
CREATE TRIGGER trg_student_stats_updated_at BEFORE UPDATE ON public.student_stats FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_student_mistakes_updated_at ON public.student_mistakes;
CREATE TRIGGER trg_student_mistakes_updated_at BEFORE UPDATE ON public.student_mistakes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
