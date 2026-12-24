import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { useLanguageStore } from '../store/languageStore';
import type {
  AiEngineResult,
  ExamGeneratorPayload,
  FormulaExtractorPayload,
  LectureSummarizerPayload,
  MathTutorPayload,
  MistakeDetectorPayload,
  QuotaSnapshot,
  RevisionPlanPayload,
  StudentLevelAnalyzerPayload,
} from '../types/aiEngine';

async function getEngineHeaders() {
  const language = useLanguageStore.getState().language;
  return {
    language,
    headers: await getAuthHeaders({ 'X-Miyar-Language': language }),
  };
}

async function postEngine<TPayload, TResult>(
  endpoint: string,
  payload: TPayload,
  timeoutMs = 65000
): Promise<AiEngineResult<TResult>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const { language, headers } = await getEngineHeaders();
  try {
    const bodyObj =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { ...(payload as Record<string, any>), language }
        : payload;
    const res = await fetch(`/api/ai/engine/${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(
        err.error ||
          (language === 'en'
            ? `Request failed (status: ${res.status})`
            : `تعذر إتمام الطلب (رمز الحالة: ${res.status})`)
      );
    }
    return parseJsonResponse<AiEngineResult<TResult>>(res);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        language === 'en'
          ? 'The AI engine timed out. Please try again.'
          : 'انتهت مهلة الاتصال بمحرك الذكاء الاصطناعي، يرجى المحاولة مجدداً.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const aiEngineService = {
  async getStatus(): Promise<{
    configured: boolean;
    enabled: boolean;
    primaryModel: string;
    fallbackModel: string;
    assistants: string[];
    quota: QuotaSnapshot;
  }> {
    const { language, headers } = await getEngineHeaders();
    const res = await fetch('/api/ai/engine/status', { headers });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(
        err.error ||
          (language === 'en'
            ? 'Unable to verify AI engine status.'
            : 'تعذر التحقق من حالة محرك الذكاء الاصطناعي.')
      );
    }
    return parseJsonResponse(res);
  },

  async getQuota(): Promise<{ quota: QuotaSnapshot }> {
    const { language, headers } = await getEngineHeaders();
    const res = await fetch('/api/ai/engine/quota', { headers });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(
        err.error ||
          (language === 'en'
            ? 'Unable to fetch daily usage quota.'
            : 'تعذر جلب رصيد الطلبات اليومية.')
      );
    }
    return parseJsonResponse(res);
  },

  // 1. مدرس الرياضيات الذكي
  askMathTutor<T = any>(payload: MathTutorPayload): Promise<AiEngineResult<T>> {
    return postEngine<MathTutorPayload, T>('math-tutor', payload);
  },

  // 2. ملخص المحاضرات
  summarizeLecture<T = any>(payload: LectureSummarizerPayload): Promise<AiEngineResult<T>> {
    return postEngine<LectureSummarizerPayload, T>('lecture-summarizer', payload);
  },

  // 3. استخراج القوانين والتعاريف
  extractFormulas<T = any>(payload: FormulaExtractorPayload): Promise<AiEngineResult<T>> {
    return postEngine<FormulaExtractorPayload, T>('formula-extractor', payload);
  },

  // 4. كاشف الأخطاء الرياضية
  detectMistakes<T = any>(payload: MistakeDetectorPayload): Promise<AiEngineResult<T>> {
    return postEngine<MistakeDetectorPayload, T>('mistake-detector', payload);
  },

  // 5. مولد الامتحانات
  generateExam<T = any>(payload: ExamGeneratorPayload): Promise<AiEngineResult<T>> {
    return postEngine<ExamGeneratorPayload, T>('exam-generator', payload, 80000);
  },

  // 6. محلل مستوى الطالب
  analyzeStudentLevel<T = any>(payload: StudentLevelAnalyzerPayload = {}): Promise<AiEngineResult<T>> {
    return postEngine<StudentLevelAnalyzerPayload, T>('student-level-analyzer', payload);
  },

  // 7. مساعد إنشاء خطط المراجعة
  generateRevisionPlan<T = any>(payload: RevisionPlanPayload): Promise<AiEngineResult<T>> {
    return postEngine<RevisionPlanPayload, T>('revision-plan', payload, 75000);
  },
};
