export type SupabaseAppRole = 'student' | 'teacher' | 'admin';

export type SupabaseMigrationMode = 'firebase_primary' | 'dual_write' | 'supabase_primary';

export interface SupabaseProfile {
  id: string;
  firebase_uid: string | null;
  email: string | null;
  full_name: string;
  gender: 'male' | 'female' | null;
  governorate: string | null;
  school: string | null;
  grade: string;
  branch: string;
  section: string | null;
  phone: string | null;
  parent_phone: string | null;
  study_goal: string | null;
  avatar_url: string | null;
  student_code: string | null;
  academic_year: string | null;
  group_id: string | null;
  is_active: boolean;
  status: 'pending' | 'active' | 'suspended' | 'expired' | 'graduated' | 'archived';
  activated_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseUserRoleRow {
  user_id: string;
  role: SupabaseAppRole;
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseExam {
  id: string;
  title: string;
  description: string | null;
  subject_id: string | null;
  chapter_id: string | null;
  teacher_id: string | null;
  exam_type: string;
  duration_minutes: number;
  total_marks: number;
  passing_score: number;
  allow_retake: boolean;
  max_attempts: number;
  show_result_timing: 'immediate' | 'after_teacher_approval' | 'after_close';
  show_correct_answers: boolean;
  start_at: string | null;
  end_at: string | null;
  status: 'draft' | 'published' | 'closed' | 'archived';
  created_at: string;
  updated_at: string;
}

export interface SupabaseExamAttempt {
  id: string;
  exam_id: string;
  student_id: string;
  attempt_number: number;
  variant_code: string | null;
  status: 'in_progress' | 'submitted' | 'graded';
  grading_status: 'PENDING_TEACHER' | 'AUTO_GRADED' | 'PARTIALLY_GRADED' | 'FULLY_GRADED';
  started_at: string;
  submitted_at: string | null;
  duration_seconds: number;
  earned_marks: number;
  total_marks: number;
  percentage: number;
  passed: boolean;
  teacher_notes: string | null;
  graded_by: string | null;
  graded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseStudentResult {
  id: string;
  student_id: string;
  exam_id: string;
  attempt_id: string;
  earned_marks: number;
  total_marks: number;
  percentage: number;
  passed: boolean;
  published_at: string;
  created_at: string;
  updated_at: string;
}

export interface SupabaseAiConversation {
  id: string;
  student_id: string;
  title: string;
  chapter_id: string | null;
  lesson_id: string | null;
  topic: string | null;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface SupabaseAiMessage {
  id: string;
  conversation_id: string;
  student_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: unknown[];
  model_used: string | null;
  created_at: string;
}

export interface SupabaseStudentStats {
  student_id: string;
  questions_answered: number;
  correct_answers: number;
  wrong_answers: number;
  success_rate: number;
  time_spent_seconds: number;
  weak_topics: Record<string, number>;
  current_streak: number;
  longest_streak: number;
  last_study_date: string | null;
  updated_at: string;
}
