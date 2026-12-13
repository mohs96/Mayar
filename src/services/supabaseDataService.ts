import { requireSupabaseClientAsync } from '../lib/supabase/client';
import {
  isBrowserOnline,
  mapSupabaseError,
  SupabaseAppError,
  withSupabaseRetry,
} from '../lib/supabase/errors';
import type {
  SupabaseAiConversation,
  SupabaseAiMessage,
  SupabaseExam,
  SupabaseExamAttempt,
  SupabaseStudentResult,
  SupabaseStudentStats,
} from '../types/supabase';

async function requireAuthenticatedUserId(): Promise<string> {
  if (!isBrowserOnline()) {
    throw new SupabaseAppError({
      message: 'لا يوجد اتصال بالإنترنت حالياً.',
      code: 'OFFLINE',
      category: 'offline',
      retryable: true,
    });
  }
  const client = await requireSupabaseClientAsync();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    throw new SupabaseAppError({
      message: 'يرجى تسجيل الدخول للوصول إلى بياناتك التعليمية.',
      code: 'UNAUTHENTICATED',
      category: 'auth',
      status: 401,
    });
  }
  return data.user.id;
}

export const supabaseDataService = {
  /**
   * Fetches published curriculum chapters, units, and lessons (RLS-enforced).
   */
  async getPublishedCurriculum(): Promise<{
    chapters: any[];
    units: any[];
    lessons: any[];
  }> {
    await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();

    return withSupabaseRetry(async () => {
      const [chaptersRes, unitsRes, lessonsRes] = await Promise.all([
        client
          .from('chapters')
          .select('id, subject_id, title, description, order_index, cover_image, status')
          .eq('status', 'published')
          .order('order_index', { ascending: true }),
        client
          .from('units')
          .select('id, chapter_id, title, description, order_index, status')
          .eq('status', 'published')
          .order('order_index', { ascending: true }),
        client
          .from('lessons')
          .select('id, unit_id, chapter_id, title, summary, order_index, status')
          .eq('status', 'published')
          .order('order_index', { ascending: true }),
      ]);

      if (chaptersRes.error) throw mapSupabaseError(chaptersRes.error);
      if (unitsRes.error) throw mapSupabaseError(unitsRes.error);
      if (lessonsRes.error) throw mapSupabaseError(lessonsRes.error);

      return {
        chapters: chaptersRes.data || [],
        units: unitsRes.data || [],
        lessons: lessonsRes.data || [],
      };
    });
  },

  /**
   * Fetches published practice questions (without answer keys, which are isolated in question_answer_keys).
   */
  async getPublishedPracticeQuestions(chapterId?: string, limit = 50): Promise<any[]> {
    await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();
    const safeLimit = Math.min(100, Math.max(1, limit));

    return withSupabaseRetry(async () => {
      let query = client
        .from('question_bank')
        .select('id, chapter_id, unit_id, lesson_id, topic, question_type, difficulty, question_text, options, default_marks, is_ministerial, source_year, source_round')
        .eq('status', 'published')
        .eq('exam_only', false)
        .limit(safeLimit);

      if (chapterId) {
        query = query.eq('chapter_id', chapterId);
      }

      const { data, error } = await query;
      if (error) throw mapSupabaseError(error);
      return data || [];
    });
  },

  /**
   * Strictly returns ONLY the authenticated student's own exam attempts, official results, and stats.
   * Protected both by client filter (`student_id = uid`) and PostgreSQL RLS (`student_id = auth.uid()`).
   */
  async getMyExamsAndResults(): Promise<{
    exams: SupabaseExam[];
    attempts: SupabaseExamAttempt[];
    results: SupabaseStudentResult[];
    stats: SupabaseStudentStats | null;
  }> {
    const studentId = await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();

    return withSupabaseRetry(async () => {
      const [examsRes, attemptsRes, resultsRes, statsRes] = await Promise.all([
        client
          .from('exams')
          .select('*')
          .in('status', ['published', 'closed'])
          .order('created_at', { ascending: false })
          .limit(100),
        client
          .from('exam_attempts')
          .select('*')
          .eq('student_id', studentId)
          .order('started_at', { ascending: false })
          .limit(100),
        client
          .from('student_results')
          .select('*')
          .eq('student_id', studentId)
          .order('published_at', { ascending: false })
          .limit(100),
        client
          .from('student_stats')
          .select('*')
          .eq('student_id', studentId)
          .maybeSingle(),
      ]);

      if (examsRes.error) throw mapSupabaseError(examsRes.error);
      if (attemptsRes.error) throw mapSupabaseError(attemptsRes.error);
      if (resultsRes.error) throw mapSupabaseError(resultsRes.error);
      if (statsRes.error) throw mapSupabaseError(statsRes.error);

      return {
        exams: (examsRes.data || []) as SupabaseExam[],
        attempts: (attemptsRes.data || []) as SupabaseExamAttempt[],
        results: (resultsRes.data || []) as SupabaseStudentResult[],
        stats: (statsRes.data as SupabaseStudentStats | null) ?? null,
      };
    });
  },

  /**
   * Lists ONLY the signed-in student's private AI tutor conversations.
   */
  async getMyAiConversations(limit = 50): Promise<SupabaseAiConversation[]> {
    const studentId = await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();
    const safeLimit = Math.min(100, Math.max(1, limit));

    return withSupabaseRetry(async () => {
      const { data, error } = await client
        .from('ai_conversations')
        .select('*')
        .eq('student_id', studentId)
        .order('last_message_at', { ascending: false })
        .limit(safeLimit);

      if (error) throw mapSupabaseError(error);
      return (data || []) as SupabaseAiConversation[];
    });
  },

  async createMyAiConversation(params: {
    title: string;
    chapterId?: string;
    lessonId?: string;
    topic?: string;
  }): Promise<SupabaseAiConversation> {
    const studentId = await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();

    const { data, error } = await client
      .from('ai_conversations')
      .insert({
        student_id: studentId,
        title: String(params.title || 'محادثة جديدة').trim().slice(0, 180),
        chapter_id: params.chapterId || null,
        lesson_id: params.lessonId || null,
        topic: params.topic || null,
      })
      .select('*')
      .single();

    if (error) throw mapSupabaseError(error, 'تعذر إنشاء محادثة جديدة.');
    return data as SupabaseAiConversation;
  },

  async getMyConversationMessages(conversationId: string): Promise<SupabaseAiMessage[]> {
    const studentId = await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();

    return withSupabaseRetry(async () => {
      const { data, error } = await client
        .from('ai_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .eq('student_id', studentId)
        .order('created_at', { ascending: true })
        .limit(200);

      if (error) throw mapSupabaseError(error);
      return (data || []) as SupabaseAiMessage[];
    });
  },

  async appendMyAiMessage(params: {
    conversationId: string;
    role: 'user' | 'assistant';
    content: string;
    sources?: unknown[];
    modelUsed?: string;
  }): Promise<SupabaseAiMessage> {
    const studentId = await requireAuthenticatedUserId();
    const client = await requireSupabaseClientAsync();

    const { data, error } = await client
      .from('ai_messages')
      .insert({
        conversation_id: params.conversationId,
        student_id: studentId,
        role: params.role,
        content: params.content,
        sources: Array.isArray(params.sources) ? params.sources : [],
        model_used: params.modelUsed || null,
      })
      .select('*')
      .single();

    if (error) throw mapSupabaseError(error, 'تعذر حفظ الرسالة.');
    return data as SupabaseAiMessage;
  },
};
