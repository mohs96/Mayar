import crypto from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin';

export interface SmartNotifPayload {
  dedupKey: string;
  recipientType: 'student' | 'parent' | 'teacher' | 'supervisor' | 'group' | 'all';
  recipientId: string;
  studentId?: string;
  groupId?: string;
  type: 'assignment' | 'exam' | 'lesson' | 'announcement' | 'result' | 'system' | 'reminder';
  category?: string;
  title: string;
  message: string;
  actionUrl?: string;
  priority?: 'low' | 'normal' | 'high';
  createdBy?: string;
  metadata?: Record<string, any>;
}

/**
 * Generates a collision-free Firestore document ID from dedupKey.
 * Preserves readable prefix while appending a deterministic SHA-256 hash suffix
 * whenever the key exceeds 100 chars or contains non-ASCII/special characters.
 */
export function sanitizeDocId(key: string): string {
  const raw = String(key || '').trim();
  if (!raw) {
    throw new Error('dedupKey must be a non-empty string');
  }
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (clean === raw && clean.length <= 128) {
    return clean;
  }
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const prefix = clean.slice(0, 100).replace(/_+$/, '') || 'notif';
  return `${prefix}_${hash}`;
}

/**
 * Emits a deduplicated notification using deterministic document ID creation.
 * If a notification with the same dedupKey already exists, returns false without duplicating.
 */
export async function emitDeduplicatedNotification(payload: SmartNotifPayload): Promise<{ created: boolean; id: string }> {
  if (!adminDb || !payload.dedupKey?.trim()) return { created: false, id: '' };

  const docId = sanitizeDocId(payload.dedupKey);
  const nowTs = Timestamp.now();
  const nowIso = new Date().toISOString();

  const docRef = adminDb.collection('notifications').doc(docId);
  const data = {
    id: docId,
    dedupKey: payload.dedupKey,
    recipientType: payload.recipientType,
    recipientId: payload.recipientId,
    userId: payload.recipientId,
    studentId: payload.studentId || (payload.recipientType === 'student' ? payload.recipientId : ''),
    groupId: payload.groupId || null,
    type: payload.type,
    category: payload.category || payload.type,
    title: payload.title,
    message: payload.message,
    actionUrl: payload.actionUrl || '',
    link: payload.actionUrl || '',
    priority: payload.priority || 'normal',
    createdBy: payload.createdBy || 'system_smart_engine',
    metadata: payload.metadata || {},
    read: false,
    createdAt: nowTs,
    createdAtIso: nowIso,
  };

  try {
    await docRef.create(data);
    return { created: true, id: docId };
  } catch (err: any) {
    // Firestore ALREADY_EXISTS error code is 6
    if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
      return { created: false, id: docId };
    }
    console.warn('[SmartNotifications] Error creating notification:', err?.message || err);
    return { created: false, id: docId };
  }
}

export async function getActiveParentIds(studentId: string): Promise<string[]> {
  if (!adminDb || !studentId) return [];
  try {
    const snap = await adminDb
      .collection('parentStudentLinks')
      .where('studentId', '==', studentId)
      .where('status', '==', 'active')
      .get();
    return Array.from(new Set(snap.docs.map((d) => String(d.data().parentId)).filter(Boolean)));
  } catch (err) {
    console.warn('[SmartNotifications] Error loading parent links:', err);
    return [];
  }
}

export async function notifyExamResultPublished(params: {
  studentId: string;
  studentName?: string;
  examId: string;
  examTitle: string;
  attemptId: string;
  earnedMarks: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  teacherName?: string;
}) {
  if (!adminDb) return;

  const studentDoc = await adminDb.collection('students').doc(params.studentId).get().catch(() => null);
  const sName = params.studentName || studentDoc?.data()?.fullName || 'الطالب';
  const parentIds = await getActiveParentIds(params.studentId);

  // 1. Direct exam result notification to student & active parents
  await emitDeduplicatedNotification({
    dedupKey: `exam_result_${params.attemptId}_student_${params.studentId}`,
    recipientType: 'student',
    recipientId: params.studentId,
    studentId: params.studentId,
    type: 'result',
    category: 'EXAM_RESULT',
    title: `نتيجة امتحان: ${params.examTitle}`,
    message: `حصلت على ${params.earnedMarks} من ${params.totalMarks} (${params.percentage}%). ${params.passed ? 'مبارك النجاح!' : 'راجع أخطاءك لرفع مستواك.'}`,
    actionUrl: `/student/result/${params.attemptId}`,
    priority: params.passed ? 'normal' : 'high',
    metadata: { examId: params.examId, attemptId: params.attemptId, percentage: params.percentage },
  });

  for (const parentId of parentIds) {
    await emitDeduplicatedNotification({
      dedupKey: `exam_result_${params.attemptId}_parent_${parentId}`,
      recipientType: 'parent',
      recipientId: parentId,
      studentId: params.studentId,
      type: 'result',
      category: 'EXAM_RESULT',
      title: `صدور نتيجة ${sName} في امتحان: ${params.examTitle}`,
      message: `أتم الطالب ${sName} امتحان "${params.examTitle}" وحصل على ${params.earnedMarks}/${params.totalMarks} بنسبة ${params.percentage}%.`,
      actionUrl: `/parent?studentId=${params.studentId}`,
      priority: params.passed ? 'normal' : 'high',
      metadata: { examId: params.examId, attemptId: params.attemptId, percentage: params.percentage },
    });
  }

  // 2. Analyze trend vs previous attempts for Drop or Improvement alert
  try {
    const prevSnap = await adminDb
      .collection('attempts')
      .where('studentId', '==', params.studentId)
      .where('status', '==', 'submitted')
      .get();

    const prevScores = prevSnap.docs
      .filter((d) => d.id !== params.attemptId && typeof d.data().percentage === 'number')
      .map((d) => Number(d.data().percentage));

    const prevAvg = prevScores.length > 0 ? Math.round(prevScores.reduce((a, b) => a + b, 0) / prevScores.length) : null;

    const isDrop = params.percentage < 50 || (prevAvg !== null && prevAvg - params.percentage >= 15);
    const isImprovement = params.percentage >= 85 || (prevAvg !== null && params.percentage - prevAvg >= 15);

    if (isDrop) {
      const dropReason = prevAvg !== null && prevAvg - params.percentage >= 15
        ? `انخفاض بمقدار ${prevAvg - params.percentage}% مقارنة بمتوسطه السابق (${prevAvg}%)`
        : `نتيجة دون حد النجاح (${params.percentage}%)`;

      await emitDeduplicatedNotification({
        dedupKey: `perf_drop_${params.attemptId}_student_${params.studentId}`,
        recipientType: 'student',
        recipientId: params.studentId,
        studentId: params.studentId,
        type: 'reminder',
        category: 'PERFORMANCE_DROP',
        title: `تنبيه أكاديمي: تحتاج لمراجعة ${params.examTitle}`,
        message: `رُصد ${dropReason}. يُنصح بمراجعة تحليل الأخطاء والخطة الدراسية الذكية فوراً.`,
        actionUrl: `/student/mistakes`,
        priority: 'high',
      });

      for (const parentId of parentIds) {
        await emitDeduplicatedNotification({
          dedupKey: `perf_drop_${params.attemptId}_parent_${parentId}`,
          recipientType: 'parent',
          recipientId: parentId,
          studentId: params.studentId,
          type: 'reminder',
          category: 'PERFORMANCE_DROP',
          title: `تنبيه انخفاض مستوى ${sName}`,
          message: `رُصد ${dropReason} في "${params.examTitle}". يُفضّل متابعة الموضوعات غير المتقنة مع الطالب.`,
          actionUrl: `/parent?studentId=${params.studentId}`,
          priority: 'high',
        });
      }
    } else if (isImprovement) {
      const improvementReason = prevAvg !== null && params.percentage - prevAvg >= 15
        ? `تقدم ملحوظ بمقدار +${params.percentage - prevAvg}% عن متوسطه السابق!`
        : `أداء متميز بنسبة ${params.percentage}%!`;

      for (const parentId of parentIds) {
        await emitDeduplicatedNotification({
          dedupKey: `perf_up_${params.attemptId}_parent_${parentId}`,
          recipientType: 'parent',
          recipientId: parentId,
          studentId: params.studentId,
          type: 'result',
          category: 'PERFORMANCE_IMPROVEMENT',
          title: `تحسن ملحوظ في أداء ${sName}`,
          message: `حقق ${sName} ${improvementReason} في امتحان "${params.examTitle}".`,
          actionUrl: `/parent?studentId=${params.studentId}`,
          priority: 'normal',
        });
      }
    }
  } catch (trendErr) {
    console.warn('[SmartNotifications] Trend calc warning:', trendErr);
  }
}

export async function notifyPaperGradingCompleted(params: {
  studentId: string;
  studentName?: string;
  submissionId: string;
  questionId: string;
  examAttemptId?: string;
  grade: number;
  maxGrade: number;
  percentage: number;
  teacherName: string;
}) {
  if (!adminDb) return;
  const parentIds = await getActiveParentIds(params.studentId);
  const sName = params.studentName || 'الطالب';

  await emitDeduplicatedNotification({
    dedupKey: `paper_grade_${params.submissionId}_student_${params.studentId}`,
    recipientType: 'student',
    recipientId: params.studentId,
    studentId: params.studentId,
    type: 'result',
    category: 'PAPER_GRADING',
    title: 'تم تصحيح ورقة الحل واعتماد النتيجة',
    message: `قام الأستاذ ${params.teacherName} بتصحيح ورقة إجابتك وحصلت على ${params.grade} من ${params.maxGrade} (${params.percentage}%).`,
    actionUrl: params.examAttemptId ? `/student/result/${params.examAttemptId}` : `/student/question/${params.questionId}`,
    priority: params.percentage < 50 ? 'high' : 'normal',
  });

  for (const parentId of parentIds) {
    await emitDeduplicatedNotification({
      dedupKey: `paper_grade_${params.submissionId}_parent_${parentId}`,
      recipientType: 'parent',
      recipientId: parentId,
      studentId: params.studentId,
      type: 'result',
      category: 'PAPER_GRADING',
      title: `تصحيح حل ورقي للطالب ${sName}`,
      message: `اعتمد الأستاذ ${params.teacherName} درجة ${params.grade}/${params.maxGrade} (${params.percentage}%) لحل ورقي للطالب ${sName}.`,
      actionUrl: `/parent?studentId=${params.studentId}`,
      priority: params.percentage < 50 ? 'high' : 'normal',
    });
  }
}

/**
 * Scans upcoming/overdue assignments & weekly report trigger for a student and parent without duplicating alerts.
 */
export async function syncSmartAlertsForChild(studentId: string, parentId?: string) {
  if (!adminDb || !studentId) return;

  const studentDoc = await adminDb.collection('students').doc(studentId).get().catch(() => null);
  const studentData = studentDoc?.exists ? studentDoc.data()! : {};
  const studentName = studentData.fullName || 'الطالب';
  const groupId = studentData.groupId || '';

  const parentIds = parentId ? [parentId] : await getActiveParentIds(studentId);
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);

  // Check overdue or due-soon assignments
  try {
    const [assignSnap, attemptsSnap] = await Promise.all([
      adminDb.collection('assignments').where('status', '==', 'published').get(),
      adminDb.collection('assignmentAttempts').where('studentId', '==', studentId).get(),
    ]);

    const submittedAssignmentIds = new Set(
      attemptsSnap.docs
        .filter((d) => d.data().status === 'submitted' || d.data().status === 'graded')
        .map((d) => d.data().assignmentId)
    );

    for (const aDoc of assignSnap.docs) {
      const a = aDoc.data();
      if (a.groupId && groupId && a.groupId !== groupId) continue;
      if (submittedAssignmentIds.has(aDoc.id)) continue;

      if (!a.dueDate) continue;
      const due = new Date(a.dueDate);
      if (Number.isNaN(due.getTime())) continue;

      const diffHours = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
      if (diffHours < 0 && diffHours > -24 * 14) {
        // Overdue assignment
        await emitDeduplicatedNotification({
          dedupKey: `assign_overdue_${aDoc.id}_student_${studentId}_${dayKey}`,
          recipientType: 'student',
          recipientId: studentId,
          studentId,
          type: 'assignment',
          category: 'ASSIGNMENT_OVERDUE',
          title: `واجب متأخر: ${a.title}`,
          message: `تجاوزت موعد تسليم الواجب "${a.title}". يرجى إكماله لتجنب فقدان الدرجة.`,
          actionUrl: `/student/assignment/${aDoc.id}`,
          priority: 'high',
        });
        for (const pId of parentIds) {
          await emitDeduplicatedNotification({
            dedupKey: `assign_overdue_${aDoc.id}_parent_${pId}_${dayKey}`,
            recipientType: 'parent',
            recipientId: pId,
            studentId,
            type: 'assignment',
            category: 'ASSIGNMENT_OVERDUE',
            title: `تنبيه واجب متأخر للطالب ${studentName}`,
            message: `الواجب "${a.title}" متأخر ولم يتم تسليمه بعد.`,
            actionUrl: `/parent?studentId=${studentId}`,
            priority: 'high',
          });
        }
      } else if (diffHours >= 0 && diffHours <= 48) {
        // Due within 48 hours
        for (const pId of parentIds) {
          await emitDeduplicatedNotification({
            dedupKey: `assign_soon_${aDoc.id}_parent_${pId}_${dayKey}`,
            recipientType: 'parent',
            recipientId: pId,
            studentId,
            type: 'assignment',
            category: 'ASSIGNMENT_DUE_SOON',
            title: `تذكير بواجب قريب التسليم: ${studentName}`,
            message: `الواجب "${a.title}" مستحق خلال أقل من 48 ساعة ولم يكتمل تسليمه بعد.`,
            actionUrl: `/parent?studentId=${studentId}`,
            priority: 'normal',
          });
        }
      }
    }
  } catch (err) {
    console.warn('[SmartNotifications] Assignment scan warning:', err);
  }
}
