#!/bin/bash
cat << 'INNER_EOF' > src/services/studentService.ts
import { collection, doc, getDocs, getDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config';
import { Student, StudentCode, StudentGroup, AuditLog, StudentImportLog } from '../types';

export const studentService = {
  
  // --- Students ---
  async getStudents(filters?: any): Promise<Student[]> {
    let q = query(collection(db, 'students'));
    if (filters?.groupId) {
      q = query(collection(db, 'students'), where('groupId', '==', filters.groupId));
    } else if (filters?.status) {
      q = query(collection(db, 'students'), where('status', '==', filters.status));
    }
    
    const snapshot = await getDocs(q);
    const students = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Student));
    
    // Client-side filtering for simplicity and lack of composite indexes
    let filtered = students;
    if (filters) {
      if (filters.search) {
        const s = filters.search.toLowerCase();
        filtered = filtered.filter(st => st.fullName.toLowerCase().includes(s) || st.studentCode?.toLowerCase().includes(s));
      }
      if (filters.academicYear) {
        filtered = filtered.filter(st => st.academicYear === filters.academicYear);
      }
    }
    
    return filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getStudent(id: string): Promise<Student | null> {
    const docRef = doc(db, 'students', id);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    return { id: snapshot.id, ...(snapshot.data() as any) } as Student;
  },

  async updateStudent(id: string, updates: Partial<Student>, actorUid?: string): Promise<void> {
    const docRef = doc(db, 'students', id);
    await updateDoc(docRef, { ...updates, updatedAt: serverTimestamp() });
    if (actorUid) {
      await this.logAudit(actorUid, 'admin', 'update_student', 'student', id, updates);
    }
  },

  async updateStudentStatus(id: string, status: Student['status'], actorUid: string): Promise<void> {
    const docRef = doc(db, 'students', id);
    const isActive = status === 'active';
    await updateDoc(docRef, { status, isActive, updatedAt: serverTimestamp() });
    await this.logAudit(actorUid, 'admin', `update_status_${status}`, 'student', id);
  },

  // --- Student Codes ---
  async getStudentCodes(): Promise<StudentCode[]> {
    const q = query(collection(db, 'studentCodes'), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as StudentCode));
  },

  async generateBulkCodes(params: { count: number, prefix: string, academicYear: string, startingNumber: number, createdBy: string }): Promise<void> {
    const batch = writeBatch(db);
    
    for (let i = 0; i < params.count; i++) {
      const codeNumber = (params.startingNumber + i).toString().padStart(6, '0');
      const codeString = `${params.prefix}-${params.academicYear}-${codeNumber}`;
      const docRef = doc(db, 'studentCodes', codeString);
      
      batch.set(docRef, {
        code: codeString,
        status: 'unused',
        academicYear: params.academicYear,
        createdBy: params.createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    
    await batch.commit();
    await this.logAudit(params.createdBy, 'admin', 'generate_codes_bulk', 'studentCodes', `${params.count}_codes`);
  },
  
  async activateCode(codeStr: string, uid: string, email: string, fullName: string): Promise<void> {
    // 1. Find the code
    const codeDocRef = doc(db, 'studentCodes', codeStr);
    const codeDoc = await getDoc(codeDocRef);
    if (!codeDoc.exists()) throw new Error('الكود غير موجود');
    
    const codeData = codeDoc.data() as StudentCode;
    
    if (codeData.status !== 'unused') {
      throw new Error('هذا الكود مستخدم أو غير صالح');
    }

    const batch = writeBatch(db);

    // 2. Create student profile linked to this uid
    const studentRef = doc(db, 'students', uid);
    batch.set(studentRef, {
      uid,
      email,
      fullName,
      role: 'student',
      studentCode: codeData.code,
      academicYear: codeData.academicYear,
      status: 'active',
      isActive: true,
      activatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    // 3. Update UserRole
    const roleRef = doc(db, 'userRoles', uid);
    batch.set(roleRef, { role: 'student' });

    // 4. Update Code status
    batch.update(codeDoc.ref, {
      status: 'active',
      studentId: uid,
      uid: uid,
      activatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    await batch.commit();
  },

  // --- Student Groups ---
  async getGroups(): Promise<StudentGroup[]> {
    const snapshot = await getDocs(collection(db, 'studentGroups'));
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as StudentGroup))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  
  async createGroup(group: Omit<StudentGroup, 'id' | 'createdAt' | 'updatedAt'>, actorUid: string): Promise<string> {
    const docRef = await addDoc(collection(db, 'studentGroups'), {
      ...group,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await this.logAudit(actorUid, 'admin', 'create_group', 'studentGroup', docRef.id);
    return docRef.id;
  },

  // --- Audit & Logs ---
  async logAudit(actorUid: string, actorRole: string, action: string, targetType: string, targetId: string, metadata?: any): Promise<void> {
    try {
      await addDoc(collection(db, 'auditLogs'), {
        actorUid,
        actorRole,
        action,
        targetType,
        targetId,
        metadata: metadata || null,
        createdAt: serverTimestamp()
      });
    } catch (e) {
      console.error('Failed to write audit log', e);
    }
  },

  async getImportLogs(): Promise<StudentImportLog[]> {
    const q = query(collection(db, 'studentImportLogs'), orderBy('startedAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as StudentImportLog));
  }
};
INNER_EOF
