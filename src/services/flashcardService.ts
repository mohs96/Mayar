import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where 
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { getAuthHeaders } from '../lib/api';
import { Flashcard, FlashcardReview, FlashcardAiExplanation } from '../types';

export const flashcardService = {
  // Get all flashcards with optional status or filter
  async getFlashcards(filters?: {
    status?: string;
    chapterId?: string;
    lessonId?: string;
    priority?: string;
    category?: string;
  }): Promise<Flashcard[]> {
    try {
      const flashcardsRef = collection(db, 'flashcards');
      let snap;
      if (filters?.status) {
        try {
          const q = query(flashcardsRef, where('status', '==', filters.status));
          snap = await getDocs(q);
        } catch {
          snap = await getDocs(flashcardsRef);
        }
      } else {
        snap = await getDocs(flashcardsRef);
      }
      
      let cards = snap.docs.map(d => ({ id: d.id, ...d.data() } as Flashcard));

      if (filters?.status) {
        cards = cards.filter(c => c.status === filters.status);
      }
      if (filters?.chapterId) {
        cards = cards.filter(c => c.chapterId === filters.chapterId);
      }
      if (filters?.lessonId) {
        cards = cards.filter(c => c.lessonId === filters.lessonId);
      }
      if (filters?.priority) {
        cards = cards.filter(c => c.priority === filters.priority);
      }
      if (filters?.category) {
        cards = cards.filter(c => c.category === filters.category);
      }

      return cards.sort((a, b) => {
        // High priority first, then newest
        const pOrder: Record<string, number> = { high: 3, medium: 2, low: 1 };
        const diff = (pOrder[b.priority] || 0) - (pOrder[a.priority] || 0);
        if (diff !== 0) return diff;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
    } catch (error) {
      console.error('Error fetching flashcards:', error);
      return [];
    }
  },

  // Get a single flashcard by ID
  async getFlashcard(id: string): Promise<Flashcard | null> {
    try {
      const snap = await getDoc(doc(db, 'flashcards', id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Flashcard;
    } catch (error) {
      console.error('Error fetching flashcard:', error);
      return null;
    }
  },

  // Get flashcards linked to a specific lesson
  async getFlashcardsForLesson(lessonId: string): Promise<Flashcard[]> {
    return this.getFlashcards({ lessonId, status: 'published' });
  },

  // Create flashcard
  async createFlashcard(data: Omit<Flashcard, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    const ref = doc(collection(db, 'flashcards'));
    const now = new Date().toISOString();
    const flashcard: Flashcard = {
      ...data,
      id: ref.id,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, flashcard);
    return ref.id;
  },

  // Update flashcard
  async updateFlashcard(id: string, data: Partial<Flashcard>): Promise<void> {
    const ref = doc(db, 'flashcards', id);
    await updateDoc(ref, {
      ...data,
      updatedAt: new Date().toISOString()
    });
  },

  // Delete flashcard
  async deleteFlashcard(id: string): Promise<void> {
    await deleteDoc(doc(db, 'flashcards', id));
  },

  // AI Multimodal Vision Analysis for Uploaded Flashcard Image
  async analyzeImageWithAi(params: {
    imageBase64: string;
    mimeType?: string;
    topic?: string;
    chapterTitle?: string;
    category?: string;
  }): Promise<FlashcardAiExplanation> {
    const response = await fetch('/api/ai/learning/flashcard/analyze-image', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'فشل تحليل الصورة بالذكاء الاصطناعي');
    }

    return response.json();
  },

  // In-Card AI Tutor Interaction (Explain more, Give example, Test me, Similar trap)
  async interactWithCard(params: {
    cardTitle: string;
    topic: string;
    whyIsItWrong?: string;
    howToAvoid?: string;
    whatToRemember?: string;
    action: 'explain_more' | 'give_example' | 'test_me' | 'similar_trap' | 'custom_question';
    studentQuestion?: string;
  }): Promise<{ reply: string }> {
    const response = await fetch('/api/ai/learning/flashcard/interact', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'تعذر التفاعل مع البطاقة الذكية');
    }

    return response.json();
  },

  // Record student flashcard review
  async recordReview(studentId: string, flashcardId: string, mastered: boolean): Promise<void> {
    const reviewId = `${studentId}_${flashcardId}`;
    const ref = doc(db, 'flashcardReviews', reviewId);
    const existing = await getDoc(ref);

    const now = new Date().toISOString();
    if (existing.exists()) {
      const prevData = existing.data() as FlashcardReview;
      await updateDoc(ref, {
        mastered,
        needsReview: !mastered,
        reviewedAt: now,
        reviewCount: (prevData.reviewCount || 1) + 1
      });
    } else {
      const newReview: FlashcardReview = {
        id: reviewId,
        studentId,
        flashcardId,
        mastered,
        needsReview: !mastered,
        reviewedAt: now,
        reviewCount: 1
      };
      await setDoc(ref, newReview);
    }
  },

  // Get student reviews
  async getStudentReviews(studentId: string): Promise<Record<string, FlashcardReview>> {
    try {
      const q = query(
        collection(db, 'flashcardReviews'), 
        where('studentId', '==', studentId)
      );
      const snap = await getDocs(q);
      const map: Record<string, FlashcardReview> = {};
      snap.docs.forEach(d => {
        const rev = { id: d.id, ...d.data() } as FlashcardReview;
        map[rev.flashcardId] = rev;
      });
      return map;
    } catch (error) {
      console.error('Error fetching student flashcard reviews:', error);
      return {};
    }
  }
};
