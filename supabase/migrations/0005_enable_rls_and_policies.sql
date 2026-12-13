-- ============================================================================
-- 0005_enable_rls_and_policies.sql
-- Enables Row Level Security (RLS) on EVERY table and configures strict
-- least-privilege policies:
--   * Students can only read/manage their OWN profile, attempts, answers,
--     results, mistakes, progress, and AI conversations (student_id = auth.uid()).
--   * Students can NEVER access other students' rows or exam answer keys.
--   * Teachers manage educational content & grading.
--   * Admins hold full governance over roles, codes, and audit logs.
-- ============================================================================

-- 1. Enable RLS across ALL tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.textbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_answer_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_mistakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_daily_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_lesson_progress ENABLE ROW LEVEL SECURITY;

-- 2. profiles
DROP POLICY IF EXISTS "profiles_select_own_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_own_or_staff" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_admin_only" ON public.profiles;
CREATE POLICY "profiles_insert_admin_only" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR id = auth.uid());

DROP POLICY IF EXISTS "profiles_delete_admin_only" ON public.profiles;
CREATE POLICY "profiles_delete_admin_only" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 3. user_roles (users see ONLY their own role; ONLY admin can assign/modify)
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "user_roles_manage_admin_only" ON public.user_roles;
CREATE POLICY "user_roles_manage_admin_only" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. student_codes
DROP POLICY IF EXISTS "student_codes_select_staff" ON public.student_codes;
CREATE POLICY "student_codes_select_staff" ON public.student_codes
  FOR SELECT TO authenticated
  USING (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_codes_manage_admin" ON public.student_codes;
CREATE POLICY "student_codes_manage_admin" ON public.student_codes
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5. audit_logs
DROP POLICY IF EXISTS "audit_logs_select_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin_only" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "audit_logs_insert_staff" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_staff" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_teacher_or_admin() AND actor_id = auth.uid());

-- 6. Curriculum tables (subjects, chapters, units, lessons, textbooks)
DROP POLICY IF EXISTS "subjects_select_published_or_staff" ON public.subjects;
CREATE POLICY "subjects_select_published_or_staff" ON public.subjects
  FOR SELECT TO authenticated
  USING (status = 'published' OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "subjects_manage_staff" ON public.subjects;
CREATE POLICY "subjects_manage_staff" ON public.subjects
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "chapters_select_published_or_staff" ON public.chapters;
CREATE POLICY "chapters_select_published_or_staff" ON public.chapters
  FOR SELECT TO authenticated
  USING (status = 'published' OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "chapters_manage_staff" ON public.chapters;
CREATE POLICY "chapters_manage_staff" ON public.chapters
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "units_select_published_or_staff" ON public.units;
CREATE POLICY "units_select_published_or_staff" ON public.units
  FOR SELECT TO authenticated
  USING (status = 'published' OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "units_manage_staff" ON public.units;
CREATE POLICY "units_manage_staff" ON public.units
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "lessons_select_published_or_staff" ON public.lessons;
CREATE POLICY "lessons_select_published_or_staff" ON public.lessons
  FOR SELECT TO authenticated
  USING (status = 'published' OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "lessons_manage_staff" ON public.lessons;
CREATE POLICY "lessons_manage_staff" ON public.lessons
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "textbooks_select_published_or_staff" ON public.textbooks;
CREATE POLICY "textbooks_select_published_or_staff" ON public.textbooks
  FOR SELECT TO authenticated
  USING (status = 'published' OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "textbooks_manage_staff" ON public.textbooks;
CREATE POLICY "textbooks_manage_staff" ON public.textbooks
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- 7. question_bank & question_answer_keys
DROP POLICY IF EXISTS "question_bank_select_published_or_staff" ON public.question_bank;
CREATE POLICY "question_bank_select_published_or_staff" ON public.question_bank
  FOR SELECT TO authenticated
  USING ((status = 'published' AND exam_only = false) OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "question_bank_manage_staff" ON public.question_bank;
CREATE POLICY "question_bank_manage_staff" ON public.question_bank
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- Answer keys strictly isolated from students!
DROP POLICY IF EXISTS "question_answer_keys_staff_only" ON public.question_answer_keys;
CREATE POLICY "question_answer_keys_staff_only" ON public.question_answer_keys
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- 8. exams & exam_questions
DROP POLICY IF EXISTS "exams_select_published_or_staff" ON public.exams;
CREATE POLICY "exams_select_published_or_staff" ON public.exams
  FOR SELECT TO authenticated
  USING (status IN ('published', 'closed') OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "exams_manage_staff" ON public.exams;
CREATE POLICY "exams_manage_staff" ON public.exams
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "exam_questions_select_published_or_staff" ON public.exam_questions;
CREATE POLICY "exam_questions_select_published_or_staff" ON public.exam_questions
  FOR SELECT TO authenticated
  USING (
    public.is_teacher_or_admin() OR EXISTS (
      SELECT 1 FROM public.exams e
      WHERE e.id = exam_questions.exam_id
        AND e.status IN ('published', 'closed')
    )
  );

DROP POLICY IF EXISTS "exam_questions_manage_staff" ON public.exam_questions;
CREATE POLICY "exam_questions_manage_staff" ON public.exam_questions
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- 9. exam_attempts (student strictly isolated to student_id = auth.uid())
DROP POLICY IF EXISTS "exam_attempts_select_own_or_staff" ON public.exam_attempts;
CREATE POLICY "exam_attempts_select_own_or_staff" ON public.exam_attempts
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "exam_attempts_insert_own" ON public.exam_attempts;
CREATE POLICY "exam_attempts_insert_own" ON public.exam_attempts
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = auth.uid()
    AND status = 'in_progress'
    AND earned_marks = 0
    AND percentage = 0
    AND passed = false
  );

DROP POLICY IF EXISTS "exam_attempts_update_own_or_staff" ON public.exam_attempts;
CREATE POLICY "exam_attempts_update_own_or_staff" ON public.exam_attempts
  FOR UPDATE TO authenticated
  USING ((student_id = auth.uid() AND status = 'in_progress') OR public.is_teacher_or_admin())
  WITH CHECK (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "exam_attempts_delete_admin" ON public.exam_attempts;
CREATE POLICY "exam_attempts_delete_admin" ON public.exam_attempts
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 10. student_answers (student strictly isolated to student_id = auth.uid())
DROP POLICY IF EXISTS "student_answers_select_own_or_staff" ON public.student_answers;
CREATE POLICY "student_answers_select_own_or_staff" ON public.student_answers
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_answers_insert_own" ON public.student_answers;
CREATE POLICY "student_answers_insert_own" ON public.student_answers
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = auth.uid()
    AND earned_marks = 0
    AND grading_status = 'PENDING_TEACHER'
  );

DROP POLICY IF EXISTS "student_answers_update_own_or_staff" ON public.student_answers;
CREATE POLICY "student_answers_update_own_or_staff" ON public.student_answers
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin())
  WITH CHECK (student_id = auth.uid() OR public.is_teacher_or_admin());

-- 11. student_results (student strictly isolated to own published results)
DROP POLICY IF EXISTS "student_results_select_own_or_staff" ON public.student_results;
CREATE POLICY "student_results_select_own_or_staff" ON public.student_results
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_results_manage_staff" ON public.student_results;
CREATE POLICY "student_results_manage_staff" ON public.student_results
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

-- 12. student_stats & student_mistakes & student_lesson_progress
DROP POLICY IF EXISTS "student_stats_select_own_or_staff" ON public.student_stats;
CREATE POLICY "student_stats_select_own_or_staff" ON public.student_stats
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_stats_manage_staff" ON public.student_stats;
CREATE POLICY "student_stats_manage_staff" ON public.student_stats
  FOR ALL TO authenticated
  USING (public.is_teacher_or_admin())
  WITH CHECK (public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_mistakes_select_own_or_staff" ON public.student_mistakes;
CREATE POLICY "student_mistakes_select_own_or_staff" ON public.student_mistakes
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_mistakes_insert_own_or_staff" ON public.student_mistakes;
CREATE POLICY "student_mistakes_insert_own_or_staff" ON public.student_mistakes
  FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_mistakes_update_own_or_staff" ON public.student_mistakes;
CREATE POLICY "student_mistakes_update_own_or_staff" ON public.student_mistakes
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin())
  WITH CHECK (student_id = auth.uid() OR public.is_teacher_or_admin());

DROP POLICY IF EXISTS "student_lesson_progress_own_or_staff" ON public.student_lesson_progress;
CREATE POLICY "student_lesson_progress_own_or_staff" ON public.student_lesson_progress
  FOR ALL TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin())
  WITH CHECK (student_id = auth.uid() OR public.is_teacher_or_admin());

-- 13. Private Student AI Conversations, Messages, and Quotas
DROP POLICY IF EXISTS "ai_conversations_select_own_or_admin" ON public.ai_conversations;
CREATE POLICY "ai_conversations_select_own_or_admin" ON public.ai_conversations
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ai_conversations_insert_own" ON public.ai_conversations;
CREATE POLICY "ai_conversations_insert_own" ON public.ai_conversations
  FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "ai_conversations_update_own" ON public.ai_conversations;
CREATE POLICY "ai_conversations_update_own" ON public.ai_conversations
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "ai_conversations_delete_own" ON public.ai_conversations;
CREATE POLICY "ai_conversations_delete_own" ON public.ai_conversations
  FOR DELETE TO authenticated
  USING (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ai_messages_select_own_or_admin" ON public.ai_messages;
CREATE POLICY "ai_messages_select_own_or_admin" ON public.ai_messages
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "ai_messages_insert_own" ON public.ai_messages;
CREATE POLICY "ai_messages_insert_own" ON public.ai_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.ai_conversations c
      WHERE c.id = ai_messages.conversation_id
        AND c.student_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "ai_daily_quotas_select_own_or_staff" ON public.ai_daily_quotas;
CREATE POLICY "ai_daily_quotas_select_own_or_staff" ON public.ai_daily_quotas
  FOR SELECT TO authenticated
  USING (student_id = auth.uid() OR public.is_teacher_or_admin());
