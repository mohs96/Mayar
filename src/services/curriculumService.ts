import { collection, doc, getDocs, getDoc, addDoc, setDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import { Chapter, Unit, Lesson, AcademicTerm } from '../types';

export const curriculumService = {
  // Terms
  async getTerms(subjectId?: string, isAdmin: boolean = false): Promise<AcademicTerm[]> {
    try {
      const termsRef = collection(db, 'terms');
      let q: any;
      if (subjectId && isAdmin) {
        q = query(termsRef, where('subjectId', '==', subjectId));
      } else if (subjectId) {
        q = query(termsRef, where('subjectId', '==', subjectId), where('status', '==', 'published'));
      } else if (isAdmin) {
        q = query(termsRef, orderBy('order', 'asc'));
      } else {
        q = query(termsRef, where('status', '==', 'published'));
      }
      const snapshot = await getDocs(q);
      const items = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as AcademicTerm));
      return items.sort((a, b) => (a.order || 0) - (b.order || 0));
    } catch (error) {
      console.error('Error fetching terms:', error);
      return [];
    }
  },

  async saveTerm(term: Omit<AcademicTerm, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string; updatedAt?: string }) {
    const ref = term.id ? doc(db, 'terms', term.id) : doc(collection(db, 'terms'));
    const now = new Date().toISOString();
    await setDoc(
      ref,
      {
        ...term,
        id: ref.id,
        createdAt: term.createdAt || now,
        updatedAt: now,
      },
      { merge: true }
    );
    return ref.id;
  },

  // Chapters
  async getChapters(isAdmin: boolean = false, filters?: { subjectId?: string; termId?: string; gradeId?: string }): Promise<Chapter[]> {
    try {
      const chaptersRef = collection(db, 'chapters');
      const q = isAdmin
        ? query(chaptersRef, orderBy('order', 'asc'))
        : query(chaptersRef, where('status', '==', 'published'));

      const snapshot = await getDocs(q);
      let items = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Chapter));
      if (filters?.subjectId) {
        items = items.filter(c => !c.subjectId || c.subjectId === filters.subjectId);
      }
      if (filters?.termId) {
        items = items.filter(c => !c.termId || c.termId === filters.termId);
      }
      if (filters?.gradeId) {
        items = items.filter(c => !c.gradeId || c.gradeId === filters.gradeId);
      }
      return items.sort((a, b) => (a.order || 0) - (b.order || 0));
    } catch (error) {
      console.error('Error fetching chapters:', error);
      return [];
    }
  },

  async getChapter(id: string): Promise<Chapter | null> {
    try {
      const docRef = doc(db, 'chapters', id);
      const snapshot = await getDoc(docRef);
      return snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Chapter) : null;
    } catch (error) {
      console.warn('Notice fetching chapter:', error);
      return null;
    }
  },

  async addChapter(chapter: Omit<Chapter, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: any; updatedAt?: any }) {
    return addDoc(collection(db, 'chapters'), {
      ...chapter,
      createdAt: chapter.createdAt || serverTimestamp(),
      updatedAt: chapter.updatedAt || serverTimestamp(),
    });
  },

  async updateChapter(id: string, data: Partial<Chapter>) {
    const docRef = doc(db, 'chapters', id);
    return updateDoc(docRef, { ...data, updatedAt: serverTimestamp() });
  },

  // Units
  async getUnits(chapterId: string, isAdmin: boolean = false): Promise<Unit[]> {
    try {
      const unitsRef = collection(db, 'units');
      const q = isAdmin
        ? query(unitsRef, where('chapterId', '==', chapterId))
        : query(unitsRef, where('chapterId', '==', chapterId), where('status', '==', 'published'));

      const snapshot = await getDocs(q);
      const items = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Unit));
      return items.sort((a, b) => (a.order || 0) - (b.order || 0));
    } catch (error) {
      console.error('Error fetching units:', error);
      return [];
    }
  },

  async getUnit(id: string): Promise<Unit | null> {
    try {
      const docRef = doc(db, 'units', id);
      const snapshot = await getDoc(docRef);
      return snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Unit) : null;
    } catch (error) {
      console.warn('Notice fetching unit:', error);
      return null;
    }
  },

  async addUnit(unit: Omit<Unit, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: any; updatedAt?: any }) {
    return addDoc(collection(db, 'units'), {
      ...unit,
      createdAt: unit.createdAt || serverTimestamp(),
      updatedAt: unit.updatedAt || serverTimestamp(),
    });
  },

  async updateUnit(id: string, data: Partial<Unit>) {
    const docRef = doc(db, 'units', id);
    return updateDoc(docRef, { ...data, updatedAt: serverTimestamp() });
  },

  // Lessons
  async getLessons(unitId: string, isAdmin: boolean = false): Promise<Lesson[]> {
    try {
      const lessonsRef = collection(db, 'lessons');
      const q = isAdmin
        ? query(lessonsRef, where('unitId', '==', unitId))
        : query(lessonsRef, where('unitId', '==', unitId), where('status', '==', 'published'));

      const snapshot = await getDocs(q);
      const items = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Lesson));
      return items.sort((a, b) => (a.order || 0) - (b.order || 0));
    } catch (error) {
      console.error('Error fetching lessons:', error);
      return [];
    }
  },

  async getLessonsByChapter(chapterId: string, isAdmin: boolean = false): Promise<Lesson[]> {
    try {
      const lessonsRef = collection(db, 'lessons');
      const q = isAdmin
        ? query(lessonsRef, where('chapterId', '==', chapterId))
        : query(lessonsRef, where('chapterId', '==', chapterId), where('status', '==', 'published'));
      const snapshot = await getDocs(q);
      const items = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Lesson));
      return items.sort((a, b) => (a.order || 0) - (b.order || 0));
    } catch (error) {
      console.error('Error fetching lessons by chapter:', error);
      return [];
    }
  },

  async getLesson(id: string): Promise<Lesson | null> {
    try {
      const docRef = doc(db, 'lessons', id);
      const snapshot = await getDoc(docRef);
      return snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Lesson) : null;
    } catch (error) {
      console.warn('Notice fetching lesson:', error);
      return null;
    }
  },

  async addLesson(lesson: Omit<Lesson, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: any; updatedAt?: any }) {
    return addDoc(collection(db, 'lessons'), {
      ...lesson,
      createdAt: lesson.createdAt || serverTimestamp(),
      updatedAt: lesson.updatedAt || serverTimestamp(),
    });
  },

  async updateLesson(id: string, data: Partial<Lesson>) {
    const docRef = doc(db, 'lessons', id);
    return updateDoc(docRef, { ...data, updatedAt: serverTimestamp() });
  },
};

