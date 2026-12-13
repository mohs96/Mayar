-- ============================================================================
-- 0006_security_hardening_triggers_and_indexes.sql
-- Re-runnable hardening migration:
--   1. Column-level tampering protection triggers (prevents students from
--      modifying activation flags, exam grades, or answer marks via PostgREST).
--   2. Performance indexes for multi-user scale across exams, attempts,
--      questions, and AI conversations.
-- ============================================================================

-- Protect privileged profile fields when updated by non-admins
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    NEW.is_active := OLD.is_active;
    NEW.status := OLD.status;
    NEW.student_code := OLD.student_code;
    NEW.activated_at := OLD.activated_at;
    NEW.firebase_uid := OLD.firebase_uid;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileged_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileged_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_privileged_fields();

-- Protect grading fields on exam_attempts & student_answers when updated by students
CREATE OR REPLACE FUNCTION public.protect_exam_grading_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_teacher_or_admin() THEN
    NEW.earned_marks := OLD.earned_marks;
    NEW.total_marks := OLD.total_marks;
    NEW.percentage := OLD.percentage;
    NEW.passed := OLD.passed;
    NEW.correct_answers := OLD.correct_answers;
    NEW.wrong_answers := OLD.wrong_answers;
    NEW.skipped_questions := OLD.skipped_questions;
    NEW.grading_status := OLD.grading_status;
    NEW.graded_by := OLD.graded_by;
    NEW.graded_at := OLD.graded_at;
    NEW.teacher_notes := OLD.teacher_notes;
    IF OLD.status <> 'in_progress' THEN
      NEW.status := OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_exam_attempt_grades ON public.exam_attempts;
CREATE TRIGGER trg_protect_exam_attempt_grades
  BEFORE UPDATE ON public.exam_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_exam_grading_fields();

CREATE OR REPLACE FUNCTION public.protect_student_answer_grading_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_teacher_or_admin() THEN
    NEW.is_correct := OLD.is_correct;
    NEW.earned_marks := OLD.earned_marks;
    NEW.max_marks := OLD.max_marks;
    NEW.grading_status := OLD.grading_status;
    NEW.teacher_feedback := OLD.teacher_feedback;
    NEW.ai_suggested_marks := OLD.ai_suggested_marks;
    NEW.ai_feedback := OLD.ai_feedback;
    NEW.graded_by := OLD.graded_by;
    NEW.graded_at := OLD.graded_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_student_answer_grades ON public.student_answers;
CREATE TRIGGER trg_protect_student_answer_grades
  BEFORE UPDATE ON public.student_answers
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_student_answer_grading_fields();

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_firebase_uid ON public.profiles(firebase_uid);
CREATE INDEX IF NOT EXISTS idx_profiles_student_code ON public.profiles(student_code);
CREATE INDEX IF NOT EXISTS idx_chapters_subject_order ON public.chapters(subject_id, order_index);
CREATE INDEX IF NOT EXISTS idx_units_chapter_order ON public.units(chapter_id, order_index);
CREATE INDEX IF NOT EXISTS idx_lessons_unit_order ON public.lessons(unit_id, order_index);
CREATE INDEX IF NOT EXISTS idx_question_bank_chapter_status ON public.question_bank(chapter_id, status);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_exam ON public.exam_attempts(student_id, exam_id);
CREATE INDEX IF NOT EXISTS idx_student_answers_attempt_student ON public.student_answers(attempt_id, student_id);
CREATE INDEX IF NOT EXISTS idx_student_results_student ON public.student_results(student_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_mistakes_student ON public.student_mistakes(student_id, resolved);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_student_last ON public.ai_conversations(student_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_created ON public.ai_messages(conversation_id, created_at ASC);
