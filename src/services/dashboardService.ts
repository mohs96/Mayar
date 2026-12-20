import { collection, query, where, getCountFromServer, getDocs, limit, orderBy } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { isTransientConnectionError, retryOnTransientError } from '../lib/api';

export interface AdminDashboardMetrics {
  totalStudents: number;
  activeStudents: number;
  suspendedStudents: number;
  totalGroups: number;
  totalLessons: number;
  totalQuestions: number;
  ministerialQuestions: number;
  totalExams: number;
  totalAttempts: number;
  hasError?: boolean;
  failedCount?: number;
  errorMessage?: string;
}

type MetricKey = Exclude<keyof AdminDashboardMetrics, 'hasError' | 'failedCount' | 'errorMessage'>;

interface MetricTask {
  key: MetricKey;
  path: string;
  run: () => Promise<number>;
}

const EMPTY_METRICS: AdminDashboardMetrics = {
  totalStudents: 0,
  activeStudents: 0,
  suspendedStudents: 0,
  totalGroups: 0,
  totalLessons: 0,
  totalQuestions: 0,
  ministerialQuestions: 0,
  totalExams: 0,
  totalAttempts: 0,
};

function isPermissionDeniedError(error: unknown): boolean {
  const err = error as { code?: string; message?: string };
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

export const dashboardService = {
  async getAdminDashboardMetrics(): Promise<AdminDashboardMetrics> {
    const tasks: MetricTask[] = [
      { key: 'totalStudents', path: 'students', run: async () => (await getCountFromServer(collection(db, 'students'))).data().count },
      { key: 'activeStudents', path: 'students', run: async () => (await getCountFromServer(query(collection(db, 'students'), where('status', '==', 'active')))).data().count },
      { key: 'suspendedStudents', path: 'students', run: async () => (await getCountFromServer(query(collection(db, 'students'), where('status', '==', 'suspended')))).data().count },
      { key: 'totalGroups', path: 'studentGroups', run: async () => (await getCountFromServer(collection(db, 'studentGroups'))).data().count },
      { key: 'totalLessons', path: 'lessons', run: async () => (await getCountFromServer(collection(db, 'lessons'))).data().count },
      { key: 'totalQuestions', path: 'questionBank', run: async () => (await getCountFromServer(collection(db, 'questionBank'))).data().count },
      { key: 'ministerialQuestions', path: 'questionBank', run: async () => (await getCountFromServer(query(collection(db, 'questionBank'), where('isMinisterial', '==', true)))).data().count },
      { key: 'totalExams', path: 'exams', run: async () => (await getCountFromServer(collection(db, 'exams'))).data().count },
      { key: 'totalAttempts', path: 'attempts', run: async () => (await getCountFromServer(collection(db, 'attempts'))).data().count },
    ];

    const result: AdminDashboardMetrics = { ...EMPTY_METRICS };
    let failedCount = 0;
    let sawPermissionError = false;
    let sawConnectionError = false;

    // Run in waves of 3 to avoid saturating Firestore long-polling connections on startup
    const BATCH_SIZE = 3;
    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map((task) => retryOnTransientError(task.run, 2, 450))
      );

      settled.forEach((outcome, idx) => {
        const task = batch[idx];
        if (outcome.status === 'fulfilled') {
          result[task.key] = outcome.value;
        } else {
          failedCount += 1;
          if (isPermissionDeniedError(outcome.reason)) {
            sawPermissionError = true;
            console.warn(`Dashboard metric permission denied (${task.path}):`, {
              uid: auth.currentUser?.uid,
              operation: 'list',
              path: task.path,
            });
          } else if (isTransientConnectionError(outcome.reason)) {
            sawConnectionError = true;
          }
        }
      });
    }

    if (failedCount > 0) {
      result.hasError = true;
      result.failedCount = failedCount;
      if (sawPermissionError) {
        result.errorMessage = 'تعذر قراءة بعض الإحصائيات بسبب صلاحيات الحساب.';
      } else if (sawConnectionError) {
        result.errorMessage =
          failedCount === tasks.length
            ? 'تعذر الاتصال بقاعدة البيانات لتحميل الإحصائيات. يرجى إعادة المحاولة.'
            : 'تعذر تحديث بعض الإحصائيات مؤقتاً بسبب انقطاع الاتصال.';
      } else {
        result.errorMessage = 'تعذر تحميل بعض إحصائيات لوحة التحكم حالياً.';
      }
      if (sawConnectionError && !sawPermissionError) {
        console.warn(`Dashboard metrics loaded with ${failedCount}/${tasks.length} transient connection failure(s).`);
      }
    }

    return result;
  },

  async getRecentActivity(limitCount = 10) {
    try {
      const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(limitCount));
      const snapshot = await retryOnTransientError(() => getDocs(q), 1, 450);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
      if (isTransientConnectionError(error)) {
        console.warn('Recent activity temporarily unavailable due to connection issue.');
      } else {
        console.error('Error fetching recent activity:', error);
      }
      return [];
    }
  }
};

