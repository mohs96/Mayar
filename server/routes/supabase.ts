import express, { Response } from 'express';
import { adminDb } from '../lib/firebaseAdmin';
import { authenticateFirebaseUser, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import {
  checkSupabaseServerHealth,
  getMigrationMode,
  getPublicSupabaseConfig,
  getSupabaseAdminClient,
  getSupabaseUserClient,
} from '../lib/supabaseAdmin';
import {
  authenticateSupabaseUser,
  requireSupabaseRoles,
  SupabaseAuthenticatedRequest,
} from '../middleware/supabaseAuth';
import type { SupabaseAppRole } from '../../src/types/supabase';

export const supabaseRouter = express.Router();
supabaseRouter.use(express.json({ limit: '1mb' }));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_ROLES: SupabaseAppRole[] = ['student', 'teacher', 'admin'];

function getUserScopedClientOrAdmin(req: SupabaseAuthenticatedRequest) {
  return (
    (req.supabaseToken ? getSupabaseUserClient(req.supabaseToken) : null) ||
    getSupabaseAdminClient()
  );
}

/**
 * GET /api/supabase/public-config
 * Returns ONLY browser-safe public settings (URL + publishable key).
 * NEVER exposes SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.
 */
supabaseRouter.get('/public-config', (_req, res: Response) => {
  return res.json(getPublicSupabaseConfig());
});

/**
 * GET /api/supabase/health
 * Safe connectivity & migration-mode probe (exposes zero secrets or SQL details).
 */
supabaseRouter.get('/health', async (_req, res: Response) => {
  const health = await checkSupabaseServerHealth();
  return res.json({
    status: health.reachable ? 'ok' : health.configured ? 'unreachable' : 'pending_configuration',
    ...health,
  });
});

/**
 * GET /api/supabase/auth/me
 * Returns verified Supabase user, authoritative role (`student | teacher | admin`), and profile.
 */
supabaseRouter.get('/auth/me', authenticateSupabaseUser, async (req: SupabaseAuthenticatedRequest, res: Response) => {
  const user = req.supabaseUser!;
  const role = req.supabaseRole || 'student';
  const client = getUserScopedClientOrAdmin(req);

  if (!client) {
    return res.status(503).json({ error: 'تعذر الاتصال بخدمة البيانات.' });
  }

  try {
    const { data: profile, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      console.error('[Supabase /auth/me] profile query error:', error.code || error.message);
      return res.status(500).json({ error: 'تعذر جلب بيانات الملف الشخصي.' });
    }

    return res.json({
      authenticated: true,
      uid: user.id,
      email: user.email || '',
      role,
      profile: profile || null,
    });
  } catch (err) {
    console.error('[Supabase /auth/me] unexpected error:', err);
    return res.status(500).json({ error: 'تعذر إتمام التحقق من الحساب.' });
  }
});

/**
 * GET /api/supabase/student/dashboard
 * Returns strictly the authenticated student's own attempts, official results, stats, and private AI chats.
 */
supabaseRouter.get(
  '/student/dashboard',
  authenticateSupabaseUser,
  requireSupabaseRoles(['student', 'teacher', 'admin']),
  async (req: SupabaseAuthenticatedRequest, res: Response) => {
    const client = getUserScopedClientOrAdmin(req);
    if (!client) {
      return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
    }

    const studentId = req.supabaseUser!.id;

    try {
      const [attemptsRes, resultsRes, statsRes, conversationsRes] = await Promise.all([
        client
          .from('exam_attempts')
          .select('id, exam_id, status, grading_status, earned_marks, total_marks, percentage, passed, started_at, submitted_at')
          .eq('student_id', studentId)
          .order('started_at', { ascending: false })
          .limit(50),
        client
          .from('student_results')
          .select('id, exam_id, attempt_id, earned_marks, total_marks, percentage, passed, published_at')
          .eq('student_id', studentId)
          .order('published_at', { ascending: false })
          .limit(50),
        client
          .from('student_stats')
          .select('*')
          .eq('student_id', studentId)
          .maybeSingle(),
        client
          .from('ai_conversations')
          .select('id, title, chapter_id, lesson_id, topic, last_message_at, created_at')
          .eq('student_id', studentId)
          .order('last_message_at', { ascending: false })
          .limit(30),
      ]);

      if (attemptsRes.error || resultsRes.error || statsRes.error || conversationsRes.error) {
        return res.status(500).json({ error: 'تعذر تحميل بيانات الطالب حالياً.' });
      }

      return res.json({
        studentId,
        attempts: attemptsRes.data || [],
        results: resultsRes.data || [],
        stats: statsRes.data || null,
        conversations: conversationsRes.data || [],
      });
    } catch (err) {
      console.error('[Supabase /student/dashboard] error:', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء تحميل بيانات لوحة الطالب.' });
    }
  }
);

/**
 * GET /api/supabase/student/conversations/:conversationId/messages
 * Enforces strict ownership: a student can never read another student's AI conversation.
 */
supabaseRouter.get(
  '/student/conversations/:conversationId/messages',
  authenticateSupabaseUser,
  requireSupabaseRoles(['student', 'teacher', 'admin']),
  async (req: SupabaseAuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.conversationId || '').trim();
    if (!UUID_RE.test(conversationId)) {
      return res.status(400).json({ error: 'معرف المحادثة غير صالح.' });
    }

    const client = getUserScopedClientOrAdmin(req);
    if (!client) {
      return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
    }

    const callerId = req.supabaseUser!.id;
    const isAdmin = req.supabaseRole === 'admin';

    try {
      const convRes = await client
        .from('ai_conversations')
        .select('id, student_id, title')
        .eq('id', conversationId)
        .maybeSingle();

      if (convRes.error) {
        return res.status(500).json({ error: 'تعذر التحقق من المحادثة.' });
      }
      if (!convRes.data) {
        return res.status(404).json({ error: 'المحادثة غير موجودة.' });
      }
      if (convRes.data.student_id !== callerId && !isAdmin) {
        return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى محادثات طالب آخر.' });
      }

      const msgRes = await client
        .from('ai_messages')
        .select('id, conversation_id, role, content, sources, model_used, created_at')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .limit(200);

      if (msgRes.error) {
        return res.status(500).json({ error: 'تعذر جلب رسائل المحادثة.' });
      }

      return res.json({
        conversation: convRes.data,
        messages: msgRes.data || [],
      });
    } catch (err) {
      console.error('[Supabase /student/conversations/:id/messages] error:', err);
      return res.status(500).json({ error: 'تعذر تحميل سجل المحادثة حالياً.' });
    }
  }
);

/**
 * GET /api/supabase/teacher/exams
 * POST /api/supabase/teacher/exams
 * Teacher & Admin exam management endpoints using RLS-enforced user client.
 */
supabaseRouter.get(
  '/teacher/exams',
  authenticateSupabaseUser,
  requireSupabaseRoles(['teacher', 'admin']),
  async (req: SupabaseAuthenticatedRequest, res: Response) => {
    const client = getUserScopedClientOrAdmin(req);
    if (!client) {
      return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
    }

    try {
      const { data, error } = await client
        .from('exams')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        return res.status(500).json({ error: 'تعذر جلب قائمة الامتحانات.' });
      }

      return res.json({ exams: data || [] });
    } catch (err) {
      console.error('[Supabase /teacher/exams] GET error:', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء تحميل الامتحانات.' });
    }
  }
);

supabaseRouter.post(
  '/teacher/exams',
  authenticateSupabaseUser,
  requireSupabaseRoles(['teacher', 'admin']),
  async (req: SupabaseAuthenticatedRequest, res: Response) => {
    const client = getUserScopedClientOrAdmin(req);
    if (!client) {
      return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
    }

    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 200);
    if (title.length < 3) {
      return res.status(400).json({ error: 'عنوان الامتحان مطلوب (3 أحرف على الأقل).' });
    }

    const durationMinutes = Math.min(360, Math.max(5, Number(body.durationMinutes || 60)));
    const totalMarks = Math.min(1000, Math.max(1, Number(body.totalMarks || 100)));
    const passingScore = Math.min(100, Math.max(0, Number(body.passingScore || 50)));
    const status = body.status === 'published' ? 'published' : 'draft';

    try {
      const { data, error } = await client
        .from('exams')
        .insert({
          title,
          description: typeof body.description === 'string' ? body.description.trim().slice(0, 1000) : null,
          subject_id: typeof body.subjectId === 'string' ? body.subjectId.trim() || null : null,
          chapter_id: typeof body.chapterId === 'string' ? body.chapterId.trim() || null : null,
          teacher_id: req.supabaseUser!.id,
          duration_minutes: durationMinutes,
          total_marks: totalMarks,
          passing_score: passingScore,
          status,
        })
        .select('*')
        .single();

      if (error) {
        return res.status(500).json({ error: 'تعذر إنشاء الامتحان في قاعدة البيانات.' });
      }

      return res.status(201).json({ exam: data });
    } catch (err) {
      console.error('[Supabase /teacher/exams] POST error:', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء إنشاء الامتحان.' });
    }
  }
);

/**
 * POST /api/supabase/admin/roles
 * Strictly Admin-only endpoint using Server Service Role Key to assign roles (`student`, `teacher`, `admin`).
 */
supabaseRouter.post(
  '/admin/roles',
  authenticateSupabaseUser,
  requireSupabaseRoles(['admin']),
  async (req: SupabaseAuthenticatedRequest, res: Response) => {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient) {
      return res.status(503).json({
        error: 'مفتاح إدارة الخادم غير مهيأ لتعديل الأدوار.',
      });
    }

    const targetUserId = String(req.body?.userId || '').trim();
    const nextRole = String(req.body?.role || '').trim() as SupabaseAppRole;

    if (!UUID_RE.test(targetUserId)) {
      return res.status(400).json({ error: 'معرف المستخدم المستهدف غير صالح.' });
    }
    if (!VALID_ROLES.includes(nextRole)) {
      return res.status(400).json({ error: 'الدور يجب أن يكون student أو teacher أو admin.' });
    }
    if (targetUserId === req.supabaseUser!.id && nextRole !== 'admin') {
      return res.status(400).json({ error: 'لا يمكنك خفض صلاحية حسابك الإداري من هذه الواجهة.' });
    }

    try {
      const { error: upsertErr } = await adminClient
        .from('user_roles')
        .upsert(
          {
            user_id: targetUserId,
            role: nextRole,
            assigned_by: req.supabaseUser!.id,
          },
          { onConflict: 'user_id' }
        );

      if (upsertErr) {
        return res.status(500).json({ error: 'تعذر تحديث صلاحية المستخدم.' });
      }

      await adminClient.from('audit_logs').insert({
        actor_id: req.supabaseUser!.id,
        actor_role: 'admin',
        action: 'UPDATE_USER_ROLE',
        target_type: 'user_roles',
        target_id: targetUserId,
        metadata: { nextRole },
      });

      return res.json({ success: true, userId: targetUserId, role: nextRole });
    } catch (err) {
      console.error('[Supabase /admin/roles] error:', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء تحديث الصلاحيات.' });
    }
  }
);

/**
 * GET /api/supabase/admin/migration-status
 * Safe read-only comparison between existing Firestore DB and target Supabase tables
 * for staged zero-downtime migration verification (authenticated via Firebase Admin).
 */
supabaseRouter.get(
  '/admin/migration-status',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (_req: AuthenticatedRequest, res: Response) => {
    const migrationMode = getMigrationMode();
    const health = await checkSupabaseServerHealth();
    const adminClient = getSupabaseAdminClient();

    const firestoreCounts: Record<string, number | null> = {
      users: null,
      students: null,
      chapters: null,
      questionBank: null,
      exams: null,
      attempts: null,
      aiConversations: null,
    };

    if (adminDb) {
      const collections = Object.keys(firestoreCounts);
      const countResults = await Promise.all(
        collections.map(async (col) => {
          try {
            const snap = await adminDb!.collection(col).count().get();
            return [col, snap.data().count] as const;
          } catch {
            return [col, null] as const;
          }
        })
      );
      countResults.forEach(([col, cnt]) => {
        firestoreCounts[col] = cnt;
      });
    }

    const supabaseCounts: Record<string, number | null> = {
      profiles: null,
      chapters: null,
      question_bank: null,
      exams: null,
      exam_attempts: null,
      student_results: null,
      ai_conversations: null,
    };

    if (adminClient) {
      const tables = Object.keys(supabaseCounts);
      const sbResults = await Promise.all(
        tables.map(async (tbl) => {
          try {
            const { count, error } = await adminClient
              .from(tbl)
              .select('*', { count: 'exact', head: true });
            return [tbl, error ? null : (count ?? 0)] as const;
          } catch {
            return [tbl, null] as const;
          }
        })
      );
      sbResults.forEach(([tbl, cnt]) => {
        supabaseCounts[tbl] = cnt;
      });
    }

    return res.json({
      migrationMode,
      firestoreActive: Boolean(adminDb),
      supabase: health,
      firestoreCounts,
      supabaseCounts,
    });
  }
);
