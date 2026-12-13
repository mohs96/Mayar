import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy 
} from 'firebase/firestore';
import { db, auth } from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { 
  Textbook, 
  TextbookPage,
  TextbookHighlight,
  TextbookNote,
  TextbookBookmark,
  StudentTextbookProgress
} from '../types';

export function buildTextbookDedupKey(params: {
  subjectId?: string;
  editionId?: string;
  edition?: string;
  title?: string;
}): string {
  const norm = (v?: string) =>
    String(v || '')
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/\s+/g, '_');
  const sub = norm(params.subjectId) || 'general';
  const ed = norm(params.editionId || params.edition) || 'default';
  const ttl = norm(params.title) || 'book';
  return params.editionId ? `${sub}__ed_${ed}` : `${sub}__ed_${ed}__${ttl.slice(0, 48)}`;
}

export function buildTextbookPageDedupKey(params: {
  textbookId: string;
  editionId?: string;
  chapterSourceId?: string;
  chapterOrder?: number;
  pdfPageNumber?: number;
  pageNumber?: number;
}): string {
  const ed = (params.editionId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const chPart = params.chapterSourceId
    ? `ch_${params.chapterSourceId.replace(/[^a-zA-Z0-9_-]/g, '_')}`
    : params.chapterOrder
    ? `ch_${Number(params.chapterOrder)}`
    : '';
  const p = Number(params.pdfPageNumber || params.pageNumber || 1);
  return chPart
    ? `${params.textbookId}__${ed}__${chPart}__pdf_${p}`
    : `${params.textbookId}__${ed}__pdf_${p}`;
}

export const textbookService = {
  // Get textbooks (defaults to published only so students comply with Firestore rules cleanly; staff passes includeUnpublished: true)
  async getTextbooks(options?: {
    includeUnpublished?: boolean;
    subjectId?: string;
    gradeId?: string;
    editionId?: string;
  }): Promise<Textbook[]> {
    if (!auth.currentUser) return [];
    try {
      const collRef = collection(db, 'textbooks');
      const q = options?.includeUnpublished
        ? collRef
        : query(collRef, where('status', '==', 'published'));
      const snap = await getDocs(q);
      let list = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Textbook));
      if (options?.subjectId) list = list.filter(b => b.subjectId === options.subjectId);
      if (options?.gradeId) list = list.filter(b => b.gradeId === options.gradeId);
      if (options?.editionId) list = list.filter(b => b.editionId === options.editionId);
      return list;
    } catch (error) {
      console.error('Error fetching textbooks:', error);
      return [];
    }
  },

  // Get a single textbook by ID (if student requests an unpublished book, Firestore rejects read and null is returned)
  async getTextbook(id: string): Promise<Textbook | null> {
    try {
      const snap = await getDoc(doc(db, 'textbooks', id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Textbook;
    } catch (error) {
      console.error('Error fetching textbook:', error);
      return null;
    }
  },

  // Detect existing duplicate textbook for the same subject+edition or exact dedupKey
  async findDuplicateTextbook(params: {
    subjectId?: string;
    editionId?: string;
    edition?: string;
    title: string;
    excludeId?: string;
  }): Promise<Textbook | null> {
    try {
      const all = await this.getTextbooks({ includeUnpublished: true });
      const targetKey = buildTextbookDedupKey(params);
      const normTitle = params.title.trim().toLowerCase().replace(/\s+/g, ' ');
      const normEdition = String(params.edition || '').trim().toLowerCase().replace(/\s+/g, ' ');

      return (
        all.find(b => {
          if (params.excludeId && b.id === params.excludeId) return false;
          if (b.dedupKey && b.dedupKey === targetKey) return true;
          if (params.editionId && b.editionId === params.editionId && b.subjectId === params.subjectId) return true;
          const bTitle = String(b.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
          const bEd = String(b.edition || '').trim().toLowerCase().replace(/\s+/g, ' ');
          return bTitle === normTitle && b.subjectId === params.subjectId && bEd === normEdition;
        }) || null
      );
    } catch {
      return null;
    }
  },

  // Create new textbook document with deduplication guard
  async createTextbook(
    data: Omit<Textbook, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { allowDuplicate?: boolean }
  ): Promise<string> {
    if (!options?.allowDuplicate) {
      const dup = await this.findDuplicateTextbook({
        subjectId: data.subjectId,
        editionId: data.editionId,
        edition: data.edition,
        title: data.title,
      });
      if (dup) {
        throw new Error(`الكتاب مسجّل مسبقاً لنفس المادة والإصدار (${dup.title} - ${dup.edition || dup.editionId || ''}).`);
      }
    }

    const ref = doc(collection(db, 'textbooks'));
    const now = new Date().toISOString();
    const dedupKey = buildTextbookDedupKey({
      subjectId: data.subjectId,
      editionId: data.editionId,
      edition: data.edition,
      title: data.title,
    });
    const cleanData = Object.fromEntries(
      Object.entries(data).filter(([, v]) => v !== undefined)
    ) as Omit<Textbook, 'id' | 'createdAt' | 'updatedAt'>;
    const textbook: Textbook = {
      ...cleanData,
      dedupKey,
      id: ref.id,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, textbook);
    return ref.id;
  },

  // Update textbook
  async updateTextbook(id: string, data: Partial<Textbook>): Promise<void> {
    const ref = doc(db, 'textbooks', id);
    const cleanData = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    await updateDoc(ref, {
      ...cleanData,
      updatedAt: new Date().toISOString(),
    });
  },

  // Delete textbook
  async deleteTextbook(id: string): Promise<void> {
    await deleteDoc(doc(db, 'textbooks', id));
  },

  // Get pages for a textbook (defaults to published only unless includeUnpublished is true; supports edition isolation)
  async getTextbookPages(
    textbookId: string,
    options?: { includeUnpublished?: boolean; editionId?: string; chapterSourceId?: string }
  ): Promise<TextbookPage[]> {
    if (!auth.currentUser) return [];
    try {
      const collRef = collection(db, 'textbookPages');
      const q = options?.includeUnpublished
        ? query(collRef, where('textbookId', '==', textbookId))
        : query(collRef, where('textbookId', '==', textbookId), where('status', '==', 'published'));
      const snap = await getDocs(q);
      let pages = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as TextbookPage));
      if (options?.editionId) {
        pages = pages.filter(p => !p.editionId || p.editionId === options.editionId);
      }
      if (options?.chapterSourceId) {
        pages = pages.filter(p => p.chapterSourceId === options.chapterSourceId);
      }
      return pages.sort((a, b) => {
        const chDiff = (a.chapterOrder ?? 0) - (b.chapterOrder ?? 0);
        if (chDiff !== 0) return chDiff;
        return (a.printedPageNumber ?? a.pdfPageNumber ?? a.pageNumber) - (b.printedPageNumber ?? b.pdfPageNumber ?? b.pageNumber);
      });
    } catch (error) {
      console.error('Error fetching textbook pages:', error);
      return [];
    }
  },

  // Get published pages linked to a specific lesson (includeUnpublished optional for staff)
  async getPagesForLesson(
    lessonId: string,
    options?: { includeUnpublished?: boolean }
  ): Promise<TextbookPage[]> {
    if (!auth.currentUser) return [];
    try {
      const collRef = collection(db, 'textbookPages');
      const q = options?.includeUnpublished
        ? query(collRef, where('lessonId', '==', lessonId))
        : query(collRef, where('lessonId', '==', lessonId), where('status', '==', 'published'));
      const snap = await getDocs(q);
      const pages = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as TextbookPage));
      return pages.sort((a, b) => (a.printedPageNumber ?? a.pageNumber) - (b.printedPageNumber ?? b.pageNumber));
    } catch (error) {
      console.error('Error fetching lesson pages:', error);
      return [];
    }
  },

  // Atomic deduplicated page upsert keyed by (textbookId, editionId, chapterSourceId/chapterOrder, pdfPageNumber)
  async upsertTextbookPage(
    data: Omit<TextbookPage, 'id' | 'createdAt'> & { id?: string }
  ): Promise<string> {
    const pdfPage = Number(data.pdfPageNumber ?? data.pageNumber ?? 1);
    const printedPage = Number(data.printedPageNumber ?? data.pageNumber ?? pdfPage);
    const dedupKey = buildTextbookPageDedupKey({
      textbookId: data.textbookId,
      editionId: data.editionId,
      chapterSourceId: data.chapterSourceId,
      chapterOrder: data.chapterOrder,
      pdfPageNumber: pdfPage,
      pageNumber: pdfPage,
    });
    const deterministicId = data.id || dedupKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    const ref = doc(db, 'textbookPages', deterministicId);
    const existingSnap = await getDoc(ref).catch(() => null);
    const now = new Date().toISOString();

    const cleanData = Object.fromEntries(
      Object.entries(data).filter(([, v]) => v !== undefined)
    ) as any;

    const payload: TextbookPage = {
      ...cleanData,
      id: deterministicId,
      pdfPageNumber: pdfPage,
      printedPageNumber: printedPage,
      pageNumber: printedPage,
      dedupKey,
      createdAt: existingSnap?.exists() ? existingSnap.data().createdAt || now : now,
      updatedAt: now,
    };

    await setDoc(ref, payload, { merge: true });
    return deterministicId;
  },

  // Create page entry in textbook (delegates to deduplicated upsert when pdfPageNumber/editionId provided)
  async createTextbookPage(data: Omit<TextbookPage, 'id' | 'createdAt'>): Promise<string> {
    return this.upsertTextbookPage(data);
  },

  // Update textbook page
  async updateTextbookPage(id: string, data: Partial<TextbookPage>): Promise<void> {
    const cleanData = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    await updateDoc(doc(db, 'textbookPages', id), {
      ...cleanData,
      updatedAt: new Date().toISOString(),
    });
  },

  // Delete page
  async deleteTextbookPage(id: string): Promise<void> {
    await deleteDoc(doc(db, 'textbookPages', id));
  },

  // ==========================================
  // Student Interaction: Highlights (التظليلات)
  // ==========================================
  async getStudentHighlights(studentId: string, textbookId: string): Promise<TextbookHighlight[]> {
    try {
      const q = query(
        collection(db, 'textbookHighlights'),
        where('studentId', '==', studentId),
        where('textbookId', '==', textbookId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as TextbookHighlight));
    } catch (err) {
      console.warn('Notice fetching student highlights:', err);
      return [];
    }
  },

  async addHighlight(highlight: Omit<TextbookHighlight, 'id' | 'createdAt'>): Promise<string> {
    const ref = doc(collection(db, 'textbookHighlights'));
    const item: TextbookHighlight = {
      ...highlight,
      id: ref.id,
      createdAt: new Date().toISOString()
    };
    await setDoc(ref, item);
    return ref.id;
  },

  async deleteHighlight(id: string): Promise<void> {
    await deleteDoc(doc(db, 'textbookHighlights', id));
  },

  // ==========================================
  // Student Interaction: Personal Notes (الملاحظات)
  // ==========================================
  async getStudentNotes(studentId: string, textbookId: string): Promise<TextbookNote[]> {
    try {
      const q = query(
        collection(db, 'textbookNotes'),
        where('studentId', '==', studentId),
        where('textbookId', '==', textbookId)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as TextbookNote))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (err) {
      console.warn('Notice fetching student textbook notes:', err);
      return [];
    }
  },

  async addNote(note: Omit<TextbookNote, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    const ref = doc(collection(db, 'textbookNotes'));
    const now = new Date().toISOString();
    const item: TextbookNote = {
      ...note,
      id: ref.id,
      createdAt: now,
      updatedAt: now
    };
    await setDoc(ref, item);
    return ref.id;
  },

  async deleteNote(id: string): Promise<void> {
    await deleteDoc(doc(db, 'textbookNotes', id));
  },

  // ==========================================
  // Student Interaction: Bookmarks (العلامات المرجعية)
  // ==========================================
  async getStudentBookmarks(studentId: string, textbookId: string): Promise<TextbookBookmark[]> {
    try {
      const q = query(
        collection(db, 'textbookBookmarks'),
        where('studentId', '==', studentId),
        where('textbookId', '==', textbookId)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map(d => ({ id: d.id, ...d.data() } as TextbookBookmark))
        .sort((a, b) => a.pageNumber - b.pageNumber);
    } catch (err) {
      console.warn('Notice fetching student textbook bookmarks:', err);
      return [];
    }
  },

  async addBookmark(bookmark: Omit<TextbookBookmark, 'id' | 'createdAt'>): Promise<string> {
    const ref = doc(collection(db, 'textbookBookmarks'));
    const item: TextbookBookmark = {
      ...bookmark,
      id: ref.id,
      createdAt: new Date().toISOString()
    };
    await setDoc(ref, item);
    return ref.id;
  },

  async deleteBookmark(id: string): Promise<void> {
    await deleteDoc(doc(db, 'textbookBookmarks', id));
  },

  // ==========================================
  // Reading Progress & Sync (مزامنة تقدم القراءة)
  // ==========================================
  async getStudentProgress(studentId: string, textbookId: string): Promise<StudentTextbookProgress | null> {
    try {
      const docId = `${studentId}_${textbookId}`;
      const snap = await getDoc(doc(db, 'studentTextbookProgress', docId));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as StudentTextbookProgress;
    } catch (err) {
      console.warn('Notice fetching student textbook progress:', err);
      return null;
    }
  },

  async saveReadingProgress(params: {
    studentId: string;
    textbookId: string;
    currentPage: number;
    printedPageNumber?: number;
    totalPages: number;
    additionalTimeSeconds?: number;
  }): Promise<void> {
    try {
      const docId = `${params.studentId}_${params.textbookId}`;
      const docRef = doc(db, 'studentTextbookProgress', docId);
      const existingSnap = await getDoc(docRef);
      const now = new Date().toISOString();

      if (existingSnap.exists()) {
        const prev = existingSnap.data() as StudentTextbookProgress;
        const highest = Math.max(prev.highestReadPage || 1, params.currentPage);
        const percent = Math.min(100, Math.round((highest / (params.totalPages || 1)) * 100));

        await updateDoc(docRef, {
          lastReadPage: params.currentPage,
          lastReadPrintedPage: params.printedPageNumber || params.currentPage,
          highestReadPage: highest,
          totalPages: params.totalPages,
          progressPercent: percent,
          totalTimeSpentSeconds: (prev.totalTimeSpentSeconds || 0) + (params.additionalTimeSeconds || 0),
          lastReadAt: now,
          updatedAt: now
        });
      } else {
        const percent = Math.min(100, Math.round((params.currentPage / (params.totalPages || 1)) * 100));
        const initial: StudentTextbookProgress = {
          id: docId,
          studentId: params.studentId,
          textbookId: params.textbookId,
          lastReadPage: params.currentPage,
          lastReadPrintedPage: params.printedPageNumber || params.currentPage,
          highestReadPage: params.currentPage,
          totalPages: params.totalPages,
          progressPercent: percent,
          totalTimeSpentSeconds: params.additionalTimeSeconds || 0,
          completedLessonIds: [],
          answeredQuestionIds: [],
          lastReadAt: now,
          updatedAt: now
        };
        await setDoc(docRef, initial);
      }
    } catch (err) {
      console.warn('Notice saving reading progress:', err);
    }
  },

  // ==========================================
  // All Student Books Progress (للوحة المتابعة الشاملة)
  // ==========================================
  async getAllStudentProgress(studentId: string): Promise<StudentTextbookProgress[]> {
    try {
      const q = query(
        collection(db, 'studentTextbookProgress'),
        where('studentId', '==', studentId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as StudentTextbookProgress));
    } catch (err) {
      console.warn('Notice fetching all student progress:', err);
      return [];
    }
  },

  // ==========================================
  // AI Textbook Assistant Client Call
  // ==========================================
  async askAiAssistant(params: {
    action: 'explain' | 'ask_question' | 'generate_quiz' | 'summarize';
    question?: string;
    textbookId?: string;
    editionId?: string;
    subjectId?: string;
    gradeId?: string;
    textbookTitle: string;
    pageNumber: number;
    printedPageNumber?: number;
    pageText?: string;
    chapterTitle?: string;
    lessonTitle?: string;
    studentId?: string;
  }) {
    const res = await fetch('/api/ai-tutor/textbook-assistant', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(params)
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'فشل التواصل مع مساعد الكتاب الذكي.');
    }
    return parseJsonResponse(res);
  }
};
