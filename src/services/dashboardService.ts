import { collection, query, where, getCountFromServer, getDocs, limit, orderBy } from 'firebase/firestore';
import { db } from '../firebase/config';

export const dashboardService = {
  async getAdminDashboardMetrics() {
    try {
      const [
        totalStudentsSnap,
        activeStudentsSnap,
        suspendedStudentsSnap,
        totalGroupsSnap,
        totalLessonsSnap,
        totalQuestionsSnap,
        ministerialQuestionsSnap,
        totalExamsSnap,
        totalAttemptsSnap,
      ] = await Promise.all([
        getCountFromServer(collection(db, 'students')),
        getCountFromServer(query(collection(db, 'students'), where('status', '==', 'active'))),
        getCountFromServer(query(collection(db, 'students'), where('status', '==', 'suspended'))),
        getCountFromServer(collection(db, 'studentGroups')),
        getCountFromServer(collection(db, 'lessons')),
        getCountFromServer(collection(db, 'questionBank')),
        getCountFromServer(query(collection(db, 'questionBank'), where('isMinisterial', '==', true))),
        getCountFromServer(collection(db, 'exams')),
        getCountFromServer(collection(db, 'attempts'))
      ]);

      return {
        totalStudents: totalStudentsSnap.data().count,
        activeStudents: activeStudentsSnap.data().count,
        suspendedStudents: suspendedStudentsSnap.data().count,
        totalGroups: totalGroupsSnap.data().count,
        totalLessons: totalLessonsSnap.data().count,
        totalQuestions: totalQuestionsSnap.data().count,
        ministerialQuestions: ministerialQuestionsSnap.data().count,
        totalExams: totalExamsSnap.data().count,
        totalAttempts: totalAttemptsSnap.data().count,
      };
    } catch (error) {
      console.error('Error fetching dashboard metrics:', error);
      throw error;
    }
  },

  async getRecentActivity(limitCount = 10) {
    try {
      const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(limitCount));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
      console.error('Error fetching recent activity:', error);
      return [];
    }
  }
};
