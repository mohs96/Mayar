import { collection, doc, getDocs, getDoc, setDoc, query, where, serverTimestamp, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { StudentProgress, Note, Bookmark } from '../types';

export const progressService = {
  // Progress
  async getStudentProgress(studentId: string): Promise<StudentProgress[]> {
    const q = query(collection(db, 'studentProgress'), where('studentId', '==', studentId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as StudentProgress));
  },

  async getLessonProgress(studentId: string, lessonId: string): Promise<StudentProgress | null> {
    const q = query(
      collection(db, 'studentProgress'),
      where('studentId', '==', studentId),
      where('lessonId', '==', lessonId)
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const docData = snapshot.docs[0];
    return { id: docData.id, ...docData.data() } as StudentProgress;
  },

  async startLesson(studentId: string, lessonId: string, chapterId: string, unitId: string): Promise<string> {
    const existing = await this.getLessonProgress(studentId, lessonId);
    if (existing) {
      // Update lastAccessedAt
      await setDoc(doc(db, 'studentProgress', existing.id), {
        lastAccessedAt: serverTimestamp()
      }, { merge: true });
      return existing.id;
    }

    const docRef = doc(collection(db, 'studentProgress'));
    await setDoc(docRef, {
      studentId,
      lessonId,
      chapterId,
      unitId,
      status: 'in_progress',
      progressPercent: 0,
      timeSpent: 0,
      startedAt: serverTimestamp(),
      lastAccessedAt: serverTimestamp()
    });
    return docRef.id;
  },

  async completeLesson(progressId: string): Promise<void> {
    await setDoc(doc(db, 'studentProgress', progressId), {
      status: 'completed',
      progressPercent: 100,
      completedAt: serverTimestamp(),
      lastAccessedAt: serverTimestamp()
    }, { merge: true });
  },

  // Notes
  async getLessonNote(studentId: string, lessonId: string): Promise<Note | null> {
    const q = query(
      collection(db, 'notes'),
      where('studentId', '==', studentId),
      where('lessonId', '==', lessonId)
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const docData = snapshot.docs[0];
    return { id: docData.id, ...docData.data() } as Note;
  },

  async saveNote(studentId: string, lessonId: string, content: string): Promise<void> {
    const existing = await this.getLessonNote(studentId, lessonId);
    if (existing) {
      await setDoc(doc(db, 'notes', existing.id), {
        content,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } else {
      const docRef = doc(collection(db, 'notes'));
      await setDoc(docRef, {
        studentId,
        lessonId,
        content,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
  },

  // Bookmarks
  async getBookmarks(studentId: string): Promise<Bookmark[]> {
    const q = query(collection(db, 'bookmarks'), where('studentId', '==', studentId));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Bookmark));
  },

  async toggleBookmark(studentId: string, lessonId: string): Promise<boolean> {
    const q = query(
      collection(db, 'bookmarks'),
      where('studentId', '==', studentId),
      where('lessonId', '==', lessonId)
    );
    const snapshot = await getDocs(q);
    
    if (!snapshot.empty) {
      // Remove
      const docRef = doc(db, 'bookmarks', snapshot.docs[0].id);
      await deleteDoc(docRef);
      return false; // Not bookmarked anymore
    } else {
      // Add
      const docRef = doc(collection(db, 'bookmarks'));
      await setDoc(docRef, {
        studentId,
        lessonId,
        createdAt: serverTimestamp()
      });
      return true; // Bookmarked
    }
  },

  async checkBookmark(studentId: string, lessonId: string): Promise<boolean> {
    const q = query(
      collection(db, 'bookmarks'),
      where('studentId', '==', studentId),
      where('lessonId', '==', lessonId)
    );
    const snapshot = await getDocs(q);
    return !snapshot.empty;
  }
};
