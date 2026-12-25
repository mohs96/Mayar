import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { useLanguageStore } from '../store/languageStore';

export type TeachingMode =
  | 'socratic'
  | 'simple'
  | 'detailed'
  | 'advanced'
  | 'mistake_check'
  | 'experiment';

export interface EducationalContextPayload {
  countryId?: string;
  countryName?: string;
  systemId?: string;
  systemName?: string;
  stageId?: string;
  stageName?: string;
  gradeId?: string;
  gradeName?: string;
  branchId?: string;
  branchName?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  unitId?: string;
  unitTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  textbookId?: string;
  textbookTitle?: string;
  pageNumber?: number;
  printedPageNumber?: number;
  pageText?: string;
}

export interface WhiteboardCommand {
  kind: 'heading' | 'equation' | 'step' | 'callout';
  text: string;
  latex?: string;
}

export interface GraphSpec {
  title: string;
  xMin: number;
  xMax: number;
  expression: string;
  secondaryExpression?: string;
  points?: Array<{ x: number; y: number; label?: string }>;
}

export interface TutorStructuredResponse {
  intent?: string;
  answer: string;
  steps?: Array<{
    stepNumber?: number;
    title?: string;
    explanation?: string;
    formulaLatex?: string;
  }>;
  hints?: string[];
  comprehensionCheck?: {
    question: string;
    options?: string[];
    expectedConcept?: string;
  };
  citations?: Array<{
    sourceId?: string;
    textbookId?: string;
    sourceTitle: string;
    pageNumber?: number;
    sourceType?: string;
    verifiedOfficial?: boolean;
  }>;
  hasSufficientSources?: boolean;
  insufficientSourceNotice?: string;
  graphSpec?: GraphSpec;
  whiteboardCommands?: WhiteboardCommand[];
  experimentGuide?: {
    title: string;
    materials: string[];
    steps: string[];
    observation: string;
    conclusion: string;
    safetyNote: string;
  };
  recommendation?: string;
  difficulty?: string;
  savedMessageId?: string;
  retrievedSources?: Array<{
    sourceId: string;
    textbookId?: string;
    sourceType: string;
    title: string;
    pageNumber?: number;
    verifiedOfficial: boolean;
  }>;
  quota?: {
    used: number;
    limit: number;
    remaining: number;
  };
  cacheHit?: boolean;
  matchTier?: 'exact' | 'semantic';
  qaMemoryId?: string;
  qaMemoryStatus?: 'auto_cached' | 'teacher_verified' | 'flagged' | 'disabled';
  verifiedByName?: string;
}

export interface AiMessage {
  id?: string;
  role: 'user' | 'ai';
  content: string;
  hasImage?: boolean;
  structuredResponse?: TutorStructuredResponse;
  createdAt?: any;
  createdAtIso?: string;
}

export interface AiConversation {
  id: string;
  studentId: string;
  title: string;
  context?: EducationalContextPayload | null;
  createdAt?: any;
  updatedAt?: any;
  lastMessageAt?: any;
  createdAtIso?: string;
  lastMessageAtIso?: string;
}

export interface TutorContextResponse {
  memory: {
    studentName: string;
    grade: string;
    branch: string;
    masteredTopics: Array<{ topic: string; accuracy: number }>;
    weakTopics: Array<{ topic: string; accuracy: number; attempts: number }>;
    recurringMistakes: Array<{
      id: string;
      topic: string;
      category: string;
      diagnosis: string;
      attemptCount: number;
    }>;
    mistakeCategorySummary: Record<string, number>;
    activeStudyPlanTitle?: string;
    activeStudyPlanFocus?: string[];
    recentTextbooks: Array<{ textbookId: string; lastReadPage: number; progressPercent: number }>;
  };
  quota: {
    used: number;
    limit: number;
    remaining: number;
    enabled: boolean;
  };
  catalog: {
    textbooks: any[];
    chapters: any[];
    lessons: any[];
  };
}

async function apiRequest<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const language = useLanguageStore.getState().language;
  const headers = await getAuthHeaders({
    ...((options.headers as Record<string, string>) || {}),
    'X-Miyar-Language': language,
  });
  let body = options.body;
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !parsed.language) {
        body = JSON.stringify({ ...parsed, language });
      }
    } catch {
      // leave non-JSON body untouched
    }
  }
  const res = await fetch(url, { ...options, body, headers });
  if (!res.ok) {
    const err = await parseJsonResponse(res).catch(() => ({}));
    throw new Error(
      err.error ||
        (language === 'en'
          ? `Request failed (status: ${res.status})`
          : `تعذر إتمام الطلب (رمز الحالة: ${res.status})`)
    );
  }
  return parseJsonResponse<T>(res);
}

export const aiTutorService = {
  async getTutorContext(): Promise<TutorContextResponse> {
    return apiRequest<TutorContextResponse>('/api/ai/tutor/context');
  },

  async getConversations(): Promise<AiConversation[]> {
    const data = await apiRequest<{ conversations: AiConversation[] }>('/api/ai/tutor/conversations');
    return data.conversations || [];
  },

  async getMessages(conversationId: string): Promise<AiMessage[]> {
    const data = await apiRequest<{ messages: AiMessage[] }>(`/api/ai/tutor/conversations/${conversationId}`);
    return data.messages || [];
  },

  async startConversation(title: string, context?: EducationalContextPayload): Promise<AiConversation> {
    const data = await apiRequest<{ conversation: AiConversation }>('/api/ai/tutor/conversations', {
      method: 'POST',
      body: JSON.stringify({ title, context }),
    });
    return data.conversation;
  },

  async deleteConversation(conversationId: string): Promise<void> {
    await apiRequest(`/api/ai/tutor/conversations/${conversationId}`, {
      method: 'DELETE',
    });
  },

  async submitFeedback(conversationId: string, messageId: string, rating: 'helpful' | 'unhelpful'): Promise<void> {
    await apiRequest('/api/ai/tutor/feedback', {
      method: 'POST',
      body: JSON.stringify({ conversationId, messageId, rating }),
    });
  },

  async askTutor(params: {
    messages: Array<{ role: string; content: string }>;
    conversationId?: string | null;
    context?: EducationalContextPayload;
    teachingMode?: TeachingMode;
    imageBase64?: string;
    mimeType?: string;
    forceFresh?: boolean;
  }): Promise<TutorStructuredResponse> {
    return apiRequest<TutorStructuredResponse>('/api/ai/tutor/ask', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async checkStep(params: {
    problemText: string;
    studentSteps: string;
    context?: EducationalContextPayload;
    imageBase64?: string;
    mimeType?: string;
  }) {
    return apiRequest('/api/ai/tutor/check-step', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async generatePractice(params: {
    context?: EducationalContextPayload;
    difficulty?: 'easy' | 'medium' | 'hard';
    sourceMode?: 'ai_practice' | 'ministerial_verified';
  }) {
    return apiRequest('/api/ai/tutor/practice/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async submitPractice(question: any, userAnswer: string) {
    return apiRequest('/api/ai/tutor/practice/submit', {
      method: 'POST',
      body: JSON.stringify({ question, userAnswer }),
    });
  },

  async transcribeAudio(audioBase64: string, mimeType: string = 'audio/webm'): Promise<{ text: string }> {
    return apiRequest<{ text: string }>('/api/ai/tutor/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType }),
    });
  },

  async synthesizeSpeech(text: string): Promise<{ audioBase64: string; mimeType: string }> {
    return apiRequest<{ audioBase64: string; mimeType: string }>('/api/ai/tutor/tts', {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async getAdminAnalytics() {
    return apiRequest('/api/ai/tutor/admin/analytics');
  },

  async updateAdminSettings(dailyLimit: number, enabled: boolean) {
    return apiRequest('/api/ai/tutor/admin/settings', {
      method: 'POST',
      body: JSON.stringify({ dailyLimit, enabled }),
    });
  },
};
