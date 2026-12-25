import { auth } from '../firebase/config';
import type {
  AiExtractedTopicDraft,
  FormulaFlashcard,
  IraqiMathChapterSeed,
  SolvedExampleCard,
  StructuredCurriculumTopic,
  VideoWalkthrough,
} from '../lib/curriculum/iraqiMathChapters';

async function getBearerToken(): Promise<string> {
  if (!auth.currentUser) {
    throw new Error('يرجى تسجيل الدخول أولاً لإدارة هيكلة المنهج.');
  }
  return auth.currentUser.getIdToken();
}

export const curriculumStructurerService = {
  async listTopics(chapterId?: string): Promise<{
    chapters: IraqiMathChapterSeed[];
    topics: StructuredCurriculumTopic[];
  }> {
    const token = await getBearerToken();
    const qs = chapterId ? `?chapterId=${encodeURIComponent(chapterId)}` : '';
    const res = await fetch(`/api/curriculum-structurer/topics${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر تحميل هيكل المنهج والمواضيع.');
    }
    return {
      chapters: Array.isArray(data.chapters) ? data.chapters : [],
      topics: Array.isArray(data.topics) ? data.topics : [],
    };
  },

  async createTopic(input: {
    chapterId: string;
    title: string;
    summary?: string;
    order?: number;
    solvedExamples?: Omit<SolvedExampleCard, 'id'>[] | SolvedExampleCard[];
    flashcards?: Omit<FormulaFlashcard, 'id'>[] | FormulaFlashcard[];
    videoWalkthrough?: VideoWalkthrough | null;
  }): Promise<StructuredCurriculumTopic> {
    const token = await getBearerToken();
    const res = await fetch('/api/curriculum-structurer/topics', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.topic) {
      throw new Error(data?.error || 'تعذر إنشاء الموضوع الجديد.');
    }
    return data.topic as StructuredCurriculumTopic;
  },

  async updateTopic(
    topicId: string,
    patch: Partial<{
      title: string;
      summary: string;
      order: number;
      solvedExamples: SolvedExampleCard[];
      flashcards: FormulaFlashcard[];
      videoWalkthrough: VideoWalkthrough | null;
    }>
  ): Promise<StructuredCurriculumTopic> {
    const token = await getBearerToken();
    const res = await fetch(`/api/curriculum-structurer/topics/${encodeURIComponent(topicId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.topic) {
      throw new Error(data?.error || 'تعذر حفظ تعديلات الموضوع.');
    }
    return data.topic as StructuredCurriculumTopic;
  },

  async reorderTopics(orderedIds: string[]): Promise<void> {
    const token = await getBearerToken();
    const res = await fetch('/api/curriculum-structurer/topics/reorder', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderedIds }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حفظ الترتيب الجديد للمواضيع.');
    }
  },

  async deleteTopic(topicId: string): Promise<void> {
    const token = await getBearerToken();
    const res = await fetch(`/api/curriculum-structurer/topics/${encodeURIComponent(topicId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حذف الموضوع.');
    }
  },

  async aiExtract(input: {
    chapterId: string;
    rawText?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
  }): Promise<{
    chapterId: string;
    chapterTitle: string;
    topics: AiExtractedTopicDraft[];
  }> {
    const token = await getBearerToken();
    const res = await fetch('/api/curriculum-structurer/ai-extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data?.topics)) {
      throw new Error(data?.error || 'تعذر إتمام التفصيل والتنظيم الذكي للمحتوى.');
    }
    return {
      chapterId: String(data.chapterId || input.chapterId),
      chapterTitle: String(data.chapterTitle || ''),
      topics: data.topics as AiExtractedTopicDraft[],
    };
  },
};
