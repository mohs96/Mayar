import { collection, query, where, getCountFromServer, getDocs, orderBy, limit, documentId, getAggregateFromServer, sum, average } from 'firebase/firestore';
import { db } from '../firebase/config';

export const analyticsService = {
  // Student Analytics
  async getStudentAnalytics() {
    const activeCount = await getCountFromServer(query(collection(db, 'students'), where('status', '==', 'active')));
    const suspendedCount = await getCountFromServer(query(collection(db, 'students'), where('status', '==', 'suspended')));
    return {
      activeStudents: activeCount.data().count,
      suspendedStudents: suspendedCount.data().count,
    };
  },

  // Question Analytics
  async getQuestionAnalytics() {
    const totalCount = await getCountFromServer(collection(db, 'questionBank'));
    const publishedCount = await getCountFromServer(query(collection(db, 'questionBank'), where('status', '==', 'published')));
    const draftCount = await getCountFromServer(query(collection(db, 'questionBank'), where('status', '==', 'draft')));
    const archivedCount = await getCountFromServer(query(collection(db, 'questionBank'), where('status', '==', 'archived')));
    const ministerialCount = await getCountFromServer(query(collection(db, 'questionBank'), where('isMinisterial', '==', true)));
    
    return {
      total: totalCount.data().count,
      published: publishedCount.data().count,
      draft: draftCount.data().count,
      archived: archivedCount.data().count,
      ministerial: ministerialCount.data().count,
      nonMinisterial: totalCount.data().count - ministerialCount.data().count
    };
  },

  // Ministerial Analytics
  async getMinisterialAnalytics() {
    try {
      const q = query(collection(db, 'questionBank'), where('isMinisterial', '==', true));
      const snap = await getDocs(q);
      const questions = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
      
      const byYear: Record<string, number> = {};
      const byRole: Record<string, number> = {};
      const byTopic: Record<string, number> = {};
      const byChapter: Record<string, number> = {};

      questions.forEach((q: any) => {
        const yr = q.ministerialYear || q.sourceYear;
        if (yr) {
          byYear[String(yr)] = (byYear[String(yr)] || 0) + 1;
        }
        const role = q.ministerialRole || q.sourceRound;
        if (role) {
          byRole[String(role)] = (byRole[String(role)] || 0) + 1;
        }
        if (q.topic) {
          byTopic[q.topic] = (byTopic[q.topic] || 0) + 1;
        }
        if (q.chapterId) {
          byChapter[q.chapterId] = (byChapter[q.chapterId] || 0) + 1;
        }
      });

      return { total: questions.length, byYear, byRole, byTopic, byChapter, questions };
    } catch (err) {
      console.error('Error in getMinisterialAnalytics:', err);
      return { total: 0, byYear: {}, byRole: {}, byTopic: {}, byChapter: {}, questions: [] };
    }
  },
  
  // Activity / Logs
  async getActivities(limitCount = 50) {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  },

  // Rankings
  async getStudentRankings() {
    // We fetch a summary of students. 
    // Note: If collection is huge, this is slow. 
    // Fetch studentStats summary collection documents.
    const snap = await getDocs(collection(db, 'studentStats'));
    const stats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    return stats;
  }
};
