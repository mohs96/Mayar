import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  limit, 
  updateDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { db, auth } from '../firebase/config';
import { getAuthHeaders } from '../lib/api';
import { 
  StudentSubmission, 
  SubmissionStatus, 
  SubmissionPage, 
  SubmissionAiAnalysis 
} from '../types';
import { mistakeService } from './mistakeService';

export const submissionService = {
  /**
   * Save or update draft submission
   */
  async saveDraft(params: {
    studentId: string;
    studentName?: string;
    questionId: string;
    pages: SubmissionPage[];
    examAttemptId?: string;
    assignmentAttemptId?: string;
    submissionId?: string;
  }): Promise<StudentSubmission> {
    const id = params.submissionId || `${params.studentId}_${params.questionId}${params.examAttemptId ? `_${params.examAttemptId}` : ''}`;
    const docRef = doc(db, 'studentSubmissions', id);
    
    const existingSnap = await getDoc(docRef);
    const existing = existingSnap.exists() ? (existingSnap.data() as StudentSubmission) : null;
    
    const submission: StudentSubmission = {
      id,
      studentId: params.studentId,
      studentName: params.studentName || existing?.studentName || 'طالب مِعيار',
      questionId: params.questionId,
      examAttemptId: params.examAttemptId,
      assignmentAttemptId: params.assignmentAttemptId,
      pages: params.pages,
      submittedAt: existing?.submittedAt || new Date().toISOString(),
      status: 'DRAFT',
      revisionNumber: (existing?.revisionNumber || 0),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await setDoc(docRef, submission, { merge: true });
    return submission;
  },

  /**
   * Submit student solution for grading
   */
  async submitSolution(params: {
    studentId: string;
    studentName?: string;
    questionId: string;
    pages: SubmissionPage[];
    maxGrade?: number;
    examAttemptId?: string;
    assignmentAttemptId?: string;
    submissionId?: string;
    questionText?: string;
    topic?: string;
  }): Promise<StudentSubmission> {
    const id = params.submissionId || `${params.studentId}_${params.questionId}${params.examAttemptId ? `_${params.examAttemptId}` : ''}`;
    const docRef = doc(db, 'studentSubmissions', id);
    
    const existingSnap = await getDoc(docRef);
    const existing = existingSnap.exists() ? (existingSnap.data() as StudentSubmission) : null;

    const submission: StudentSubmission = {
      id,
      studentId: params.studentId,
      studentName: params.studentName || existing?.studentName || 'طالب مِعيار',
      questionId: params.questionId,
      examAttemptId: params.examAttemptId,
      assignmentAttemptId: params.assignmentAttemptId,
      pages: params.pages,
      submittedAt: new Date().toISOString(),
      status: 'WAITING_FOR_TEACHER',
      maxGrade: params.maxGrade || existing?.maxGrade || 20,
      revisionNumber: (existing?.revisionNumber || 0) + 1,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await setDoc(docRef, submission, { merge: true });

    return submission;
  },

  /**
   * Fetch submission by ID
   */
  async getSubmission(id: string): Promise<StudentSubmission | null> {
    try {
      const snap = await getDoc(doc(db, 'studentSubmissions', id));
      if (!snap.exists()) return null;
      return snap.data() as StudentSubmission;
    } catch (err) {
      console.error('Error fetching submission:', err);
      return null;
    }
  },

  /**
   * Fetch a student's submission for a question
   */
  async getStudentQuestionSubmission(
    studentId: string, 
    questionId: string, 
    examAttemptId?: string
  ): Promise<StudentSubmission | null> {
    try {
      const id = `${studentId}_${questionId}${examAttemptId ? `_${examAttemptId}` : ''}`;
      const direct = await this.getSubmission(id);
      if (direct) return direct;

      const q = query(
        collection(db, 'studentSubmissions'),
        where('studentId', '==', studentId),
        where('questionId', '==', questionId),
        limit(1)
      );
      const snap = await getDocs(q);
      if (snap.empty) return null;
      return snap.docs[0].data() as StudentSubmission;
    } catch (err) {
      console.error('Error getting student submission:', err);
      return null;
    }
  },

  /**
   * Get all submissions for teacher review
   */
  async getSubmissionsForTeacher(filters?: {
    status?: SubmissionStatus;
    questionId?: string;
    examAttemptId?: string;
    limitCount?: number;
  }): Promise<StudentSubmission[]> {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (token) {
        try {
          const params = new URLSearchParams();
          if (filters?.status && (filters.status as string) !== 'ALL') params.append('status', filters.status);
          if (filters?.questionId) params.append('questionId', filters.questionId);
          if (filters?.examAttemptId) params.append('examAttemptId', filters.examAttemptId);
          if (filters?.limitCount) params.append('limit', String(filters.limitCount));

          const res = await fetch(`/api/grading/submissions?${params.toString()}`, {
            headers: {
              'Authorization': `Bearer ${token}`
            }
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.submissions)) {
              return data.submissions as StudentSubmission[];
            }
          }
        } catch (apiErr) {
          console.warn('Backend submissions API not reachable, falling back to client query:', apiErr);
        }
      }

      if (!auth.currentUser) {
        return [];
      }

      let q = query(
        collection(db, 'studentSubmissions'),
        orderBy('submittedAt', 'desc'),
        limit(filters?.limitCount || 50)
      );

      if (filters?.status && (filters.status as any) !== 'ALL') {
        q = query(
          collection(db, 'studentSubmissions'),
          where('status', '==', filters.status),
          limit(filters?.limitCount || 100)
        );
      }

      const snap = await getDocs(q);
      let list = snap.docs.map(d => ({ id: d.id, ...d.data() } as StudentSubmission));
      list.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

      if (filters?.questionId) {
        list = list.filter(s => s.questionId === filters.questionId);
      }
      if (filters?.examAttemptId) {
        list = list.filter(s => s.examAttemptId === filters.examAttemptId);
      }

      return list;
    } catch (err: any) {
      console.warn('Notice fetching submissions for teacher:', err?.message || err);
      return [];
    }
  },

  /**
   * Teacher approves and grades submission
   * Production: Authoritative Server-side endpoint with atomic transaction across
   * submission, attempts, mistake records, mastery, notifications, and audit logs.
   */
  async gradeSubmission(params: {
    submissionId: string;
    teacherId: string;
    teacherName: string;
    grade: number;
    maxGrade?: number;
    feedback: string;
    stepNotes?: { stepIndex: number; comment: string; deduction?: number }[];
    mistakeTags?: string[];
    questionDetails?: { topic?: string; chapterId?: string; lessonId?: string; questionText?: string };
  }): Promise<void> {
    const token = await auth.currentUser?.getIdToken();

    if (token) {
      const response = await fetch(`/api/grading/submissions/${encodeURIComponent(params.submissionId)}/grade`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          grade: params.grade,
          maxGrade: params.maxGrade,
          feedback: params.feedback,
          stepNotes: params.stepNotes,
          mistakeTags: params.mistakeTags,
          questionDetails: params.questionDetails
        })
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || 'فشل اعتماد التصحيح من خادم المنظومة');
      }

      return;
    }

    // Direct Firestore update fallback if offline/no token (e.g., testing mode)
    const docRef = doc(db, 'studentSubmissions', params.submissionId);
    const subSnap = await getDoc(docRef);
    if (!subSnap.exists()) throw new Error('ورقة الحل غير موجودة');
    const submission = subSnap.data() as StudentSubmission;

    const updates: Partial<StudentSubmission> = {
      status: 'GRADED',
      teacherGrade: params.grade,
      maxGrade: params.maxGrade || submission.maxGrade || 20,
      teacherFeedback: params.feedback,
      gradedBy: params.teacherId,
      gradedByName: params.teacherName,
      gradedAt: new Date().toISOString(),
      stepNotes: params.stepNotes || [],
      mistakeTags: params.mistakeTags || [],
      updatedAt: new Date().toISOString()
    };

    await updateDoc(docRef, updates);

    if (params.mistakeTags && params.mistakeTags.length > 0 && params.grade < (params.maxGrade || 20)) {
      try {
        await mistakeService.recordTeacherIdentifiedMistake({
          studentId: submission.studentId,
          questionId: submission.questionId,
          topic: params.questionDetails?.topic || 'رياضيات السادس العلمي',
          chapterId: params.questionDetails?.chapterId,
          userAnswer: `ورقة حل برقم تسليم: ${submission.id}`,
          correctAnswer: 'خطوات الحل النموذجي المعتمد',
          mistakeCategory: (params.mistakeTags[0] as any) || 'Calculation',
          diagnosis: params.feedback,
          remediation: params.stepNotes?.map(s => s.comment).join(' | ') || 'راجع تصحيح الأستاذ التفصيلي لورقة الحل'
        });
      } catch (err) {
        console.warn('Could not auto-log to mistake notebook:', err);
      }
    }
  },

  /**
   * Request resubmission from student (e.g. blurry image or incomplete page)
   */
  async requestResubmission(params: {
    submissionId: string;
    teacherId: string;
    teacherName: string;
    reason: string;
  }): Promise<void> {
    const token = await auth.currentUser?.getIdToken();

    if (token) {
      const response = await fetch(`/api/grading/submissions/${encodeURIComponent(params.submissionId)}/request-resubmission`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          reason: params.reason
        })
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || 'فشل إرسال طلب إعادة الرفع');
      }

      return;
    }

    const docRef = doc(db, 'studentSubmissions', params.submissionId);
    await updateDoc(docRef, {
      status: 'RESUBMISSION_REQUIRED',
      resubmissionReason: params.reason,
      gradedBy: params.teacherId,
      gradedByName: params.teacherName,
      gradedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  },

  /**
   * Trigger AI Vision Analysis on the solution paper
   */
  async triggerAiSolutionAnalysis(
    submissionId: string, 
    data: {
      questionText: string;
      topic?: string;
      pages: SubmissionPage[];
      maxMarks?: number;
    }
  ): Promise<SubmissionAiAnalysis | null> {
    try {
      const response = await fetch('/api/ai/learning/analyze-solution-image', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          submissionId,
          questionText: data.questionText,
          topic: data.topic,
          pages: data.pages,
          maxMarks: data.maxMarks || 20
        })
      });

      if (!response.ok) {
        return null;
      }

      const result: SubmissionAiAnalysis = await response.json();
      return result;
    } catch (err) {
      console.warn('AI analysis error:', err);
      return null;
    }
  }
};
