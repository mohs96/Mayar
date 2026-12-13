#!/bin/bash

# Update assignmentService.ts to grade on server
cat << 'INNER' > src/services/assignmentService.ts
import { db } from '../firebase/config';
import { collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Assignment, AssignmentTarget, AssignmentAttempt } from '../types/assignment';
import { Question } from '../types';
import { questionBankService } from './questionBankService';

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
    return assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Assignment)).filter(a => validAssignmentIds.has(a.id)).sort((a: any, b: any) => b.createdAt?.toMillis() - a.createdAt?.toMillis());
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

    const assignment = await this.getAssignment(attempt.assignmentId);
    if (!assignment) throw new Error('Assignment not found');

    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let earned = 0;
    
    const marksPerQuestion = assignment.totalMarks / assignment.totalQuestions;

    for (const qId of assignment.questionIds) {
       const q = await questionBankService.getQuestion(qId);
       if (!q) { skipped++; continue; }
       
       const ans = attempt.answers[qId];
       if (!ans) {
         skipped++;
       } else {
         if (ans === q.correctAnswer || (Array.isArray(q.correctAnswer) && q.correctAnswer.includes(ans))) {
           correct++;
           earned += marksPerQuestion;
         } else {
           wrong++;
         }
       }
    }

    const percentage = Math.round((earned / assignment.totalMarks) * 100);
    const passed = percentage >= assignment.passingScore;

    await updateDoc(doc(db, 'assignmentAttempts', attemptId), {
      status: 'completed',
      submittedAt: serverTimestamp(),
      correctAnswers: correct,
      wrongAnswers: wrong,
      skippedQuestions: skipped,
      earnedMarks: earned,
      percentage,
      passed
    });
    
    return await this.getAttempt(attemptId) as AssignmentAttempt;
  }
};
INNER
