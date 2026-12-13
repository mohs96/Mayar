import { db } from '../firebase/config';
import { collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Assignment, AssignmentTarget, AssignmentAttempt } from '../types/assignment';
import { Question } from '../types';
import { questionBankService } from './questionBankService';
import { parseJsonResponse } from '../lib/api';
import { toSafeMillis } from '../lib/dateUtils';

export const assignmentService = {
  async createAssignment(assignment: Omit<Assignment, 'id' | 'createdAt' | 'updatedAt'>, targets: Omit<AssignmentTarget, 'id' | 'assignmentId' | 'createdAt'>[], questions: Question[]): Promise<string> {
    const batch = writeBatch(db);
    const assignmentRef = doc(collection(db, 'assignments'));
    const assignmentData = { ...assignment, questionIds: questions.map(q => q.id), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    batch.set(assignmentRef, assignmentData);
    for (const t of targets) {
      const targetRef = doc(collection(db, 'assignmentTargets'));
      batch.set(targetRef, { ...t, assignmentId: assignmentRef.id, createdAt: serverTimestamp() });
    }
    const logRef = doc(collection(db, 'auditLogs'));
    batch.set(logRef, { action: 'CREATE_ASSIGNMENT', details: `Created assignment: ${assignment.title}`, userId: assignment.createdBy, userRole: assignment.createdByRole, createdAt: serverTimestamp() });
    await batch.commit();
    return assignmentRef.id;
  },
  async updateAssignment(
    id: string,
    updates: Partial<Omit<Assignment, 'id' | 'createdAt'>>,
    targets: Omit<AssignmentTarget, 'id' | 'assignmentId' | 'createdAt'>[],
    userId: string,
    role: string
  ): Promise<void> {
    const batch = writeBatch(db);
    const assignmentRef = doc(db, 'assignments', id);
    const cleanUpdates: Record<string, any> = { ...updates, updatedAt: serverTimestamp() };
    Object.keys(cleanUpdates).forEach((k) => {
      if (cleanUpdates[k] === undefined) delete cleanUpdates[k];
    });
    batch.update(assignmentRef, cleanUpdates);

    const existingTargetsSnap = await getDocs(query(collection(db, 'assignmentTargets'), where('assignmentId', '==', id)));
    existingTargetsSnap.docs.forEach((d) => batch.delete(d.ref));

    for (const t of targets) {
      const targetRef = doc(collection(db, 'assignmentTargets'));
      batch.set(targetRef, { ...t, assignmentId: id, createdAt: serverTimestamp() });
    }

    const logRef = doc(collection(db, 'auditLogs'));
    batch.set(logRef, {
      action: 'UPDATE_ASSIGNMENT',
      details: `Updated assignment: ${updates.title || id}`,
      userId,
      userRole: role,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  },
  async getAssignmentTargets(assignmentId: string): Promise<AssignmentTarget[]> {
    const snap = await getDocs(query(collection(db, 'assignmentTargets'), where('assignmentId', '==', assignmentId)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AssignmentTarget));
  },
  async getAllAttempts(): Promise<AssignmentAttempt[]> {
    const snap = await getDocs(collection(db, 'assignmentAttempts'));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as AssignmentAttempt));
  },
  async updateAssignmentStatus(id: string, status: Assignment['status'], userId: string, role: string): Promise<void> {
    const batch = writeBatch(db);
    batch.update(doc(db, 'assignments', id), { status, updatedAt: serverTimestamp() });
    batch.set(doc(collection(db, 'auditLogs')), { action: 'UPDATE_ASSIGNMENT', details: `Updated assignment ${id} status to ${status}`, userId, userRole: role, createdAt: serverTimestamp() });
    await batch.commit();
  },
  async getAdminAssignments(): Promise<Assignment[]> {
    const q = query(collection(db, 'assignments'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as Assignment));
  },
  async getStudentAssignments(studentId: string, groupId?: string, year?: string): Promise<Assignment[]> {
    const targetsSnap = await getDocs(collection(db, 'assignmentTargets'));
    const allTargets = targetsSnap.docs.map(d => d.data() as AssignmentTarget);
    const validAssignmentIds = new Set<string>();
    allTargets.forEach(t => {
      if (t.targetType === 'all' || (t.targetType === 'student' && t.targetId === studentId) || (t.targetType === 'group' && t.targetId === groupId) || (t.targetType === 'academicYear' && t.targetId === year)) {
        validAssignmentIds.add(t.assignmentId);
      }
    });
    if (validAssignmentIds.size === 0) return [];
    const assignmentsSnap = await getDocs(query(collection(db, 'assignments'), where('status', 'in', ['published', 'closed'])));
    return assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Assignment)).filter(a => validAssignmentIds.has(a.id)).sort((a: any, b: any) => toSafeMillis(b.createdAt) - toSafeMillis(a.createdAt));
  },
  async getAssignment(id: string): Promise<Assignment | null> {
    const snap = await getDoc(doc(db, 'assignments', id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as Assignment;
  },
  async getStudentAttempt(assignmentId: string, studentId: string): Promise<AssignmentAttempt | null> {
    const q = query(collection(db, 'assignmentAttempts'), where('assignmentId', '==', assignmentId), where('studentId', '==', studentId));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return { id: snap.docs[0].id, ...snap.docs[0].data() } as AssignmentAttempt;
  },
  async getAttempt(attemptId: string): Promise<AssignmentAttempt | null> {
    const snap = await getDoc(doc(db, 'assignmentAttempts', attemptId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as AssignmentAttempt;
  },
  async saveAttempt(attempt: Omit<AssignmentAttempt, 'id'>): Promise<string> {
    const existing = await this.getStudentAttempt(attempt.assignmentId, attempt.studentId);
    if (existing && existing.status === 'in_progress') {
       await updateDoc(doc(db, 'assignmentAttempts', existing.id), { ...attempt });
       return existing.id;
    } else {
       const docRef = await addDoc(collection(db, 'assignmentAttempts'), attempt);
       return docRef.id;
    }
  },
  async submitAttempt(attemptId: string): Promise<AssignmentAttempt> {
    const attempt = await this.getAttempt(attemptId);
    if (!attempt) throw new Error('Attempt not found');
    if (attempt.status !== 'in_progress') return attempt;
    
    // Convert answers map to array for the backend API
    const answers = Object.entries(attempt.answers).map(([questionId, selectedAnswer]) => ({
      questionId,
      selectedAnswer,
      textAnswer: selectedAnswer // send as both for the generic backend logic
    }));
    
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const token = await auth.currentUser?.getIdToken();
    
    if (!token) throw new Error('يرجى تسجيل الدخول أولاً');
    
    const response = await fetch(`/api/grading/assignments/${attemptId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ answers })
    });
    
    if (!response.ok) {
      const errorData = await parseJsonResponse(response).catch(() => ({}));
      throw new Error(errorData.error || `حدث خطأ أثناء تسليم الواجب (رمز الخطأ: ${response.status})`);
    }

    const data = await parseJsonResponse(response);
    return data.attempt as AssignmentAttempt;
  }
};
