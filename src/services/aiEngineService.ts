import { getAuthHeaders, parseJsonResponse } from '../lib/api';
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

async function postEngine<TPayload, TResult>(
  endpoint: string,
  payload: TPayload,
  timeoutMs = 65000
): Promise<AiEngineResult<TResult>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/ai/engine/${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || `تعذر إتمام الطلب (رمز الحالة: ${res.status})`);
    }
    return parseJsonResponse<AiEngineResult<TResult>>(res);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('انتهت مهلة الاتصال بمحرك الذكاء الاصطناعي، يرجى المحاولة مجدداً.');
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
    const headers = await getAuthHeaders();
    const res = await fetch('/api/ai/engine/status', { headers });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر التحقق من حالة محرك الذكاء الاصطناعي.');
    }
    return parseJsonResponse(res);
  },

  async getQuota(): Promise<{ quota: QuotaSnapshot }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/ai/engine/quota', { headers });
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch(() => ({}));
      throw new Error(err.error || 'تعذر جلب رصيد الطلبات اليومية.');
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
