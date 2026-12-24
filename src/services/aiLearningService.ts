import { 
  MistakeCategory, 
  AiGeneratedQuestion, 
  LessonStructuredContent, 
  AiClassificationConfidence, 
  DuplicateMatchInfo, 
  FlashcardAiClassification,
  TextbookPageAiLinking 
} from '../types';
import { getAuthHeaders } from '../lib/api';
import { useLanguageStore } from '../store/languageStore';

async function getAiAuthHeaders(): Promise<Record<string, string>> {
  const language = useLanguageStore.getState().language;
  return getAuthHeaders({ 'X-Miyar-Language': language });
}

export interface DiagnoseResult {
  mistakeCategory: MistakeCategory;
  diagnosis: string;
  correctionStep: string;
  remediationTip: string;
}

export interface ProgressiveHintResult {
  hintText: string;
  exploratoryQuestion: string;
  conceptReminder?: string;
}

export interface MinisterialAiClassificationResult extends AiClassificationConfidence {
  duplicateMatch: DuplicateMatchInfo;
}

// In-memory cache to guarantee AI is never re-called unnecessarily
const classificationCache = new Map<string, any>();

export const aiLearningService = {
  async diagnoseMistake(params: {
    questionText: string;
    options?: string[];
    userAnswer: string | string[];
    correctAnswer: string | string[];
    topic?: string;
    studentId?: string;
  }): Promise<DiagnoseResult> {
    try {
      const response = await fetch('/api/ai/learning/diagnose-mistake', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
      });

      if (!response.ok) {
        throw new Error('فشل تحليل الخطأ');
      }

      return await response.json();
    } catch (err: any) {
      console.warn('Diagnose mistake error, using fallback:', err);
      return {
        mistakeCategory: 'Conceptual',
        diagnosis: 'يبدو أن المشكلة في تطبيق خطوات الحل أو فهم العلاقة الرياضية الأساسية للسؤال.',
        correctionStep: 'راجع القانون الأساسي، واكتب المعطيات خطوة بخطوة قبل الحساب.',
        remediationTip: 'تأكد من مراجعة الإشارات والعمليات الحسابية عند كل خطوة.'
      };
    }
  },

  async getProgressiveHint(params: {
    questionText: string;
    topic?: string;
    hintLevel: 1 | 2 | 3;
    isSocratic?: boolean;
    previousDiscussion?: any[];
  }): Promise<ProgressiveHintResult> {
    try {
      const response = await fetch('/api/ai/learning/progressive-hint', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
      });

      if (!response.ok) {
        throw new Error('فشل جلب التلميح');
      }

      return await response.json();
    } catch (err: any) {
      console.warn('Progressive hint error:', err);
      const defaults = [
        { hint: 'حدد معطيات السؤال واكتب القانون الرياضي الذي يربط بينها.', q: 'ما هو القانون المناسب لهذه المسألة؟' },
        { hint: 'انتبه للعلاقة بين المتغيرات وطريقة التبسيط المناسبة.', q: 'هل يمكنك تبسيط الطرف الأيمن أولاً؟' },
        { hint: 'طبق القاعدة خطوة بخطوة واحذر من تغيير الإشارات عند النقل.', q: 'ما هو الناتج بعد إجراء العملية الحسابية الأولى؟' }
      ];
      const d = defaults[params.hintLevel - 1] || defaults[0];
      return {
        hintText: d.hint,
        exploratoryQuestion: d.q,
        conceptReminder: 'القاعدة الأساسية هي خطوتك الأولى دائماً.'
      };
    }
  },

  async generateQuestion(params: {
    topic: string;
    difficulty?: 'easy' | 'medium' | 'hard';
    focusArea?: string;
  }): Promise<AiGeneratedQuestion> {
    const response = await fetch('/api/ai/learning/generate-question', {
      method: 'POST',
      headers: await getAiAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'فشل توليد السؤال');
    }

    return await response.json();
  },

  async generateContentStudio(params: {
    lessonTitle: string;
    chapterTitle?: string;
    unitTitle?: string;
    learningObjectives?: string[];
  }): Promise<LessonStructuredContent> {
    const response = await fetch('/api/ai/learning/content-studio/generate', {
      method: 'POST',
      headers: await getAiAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'فشل توليد محتوى الدرس');
    }

    return await response.json();
  },

  // 1. AI Ministerial Question Auto-Classification & Duplicate Detection
  async classifyMinisterialQuestion(params: {
    questionText: string;
    existingQuestions?: Array<{ id: string; questionText: string }>;
    availableChapters?: Array<{ id: string; title: string }>;
    availableLessons?: Array<{ id: string; title: string; chapterId?: string }>;
  }): Promise<MinisterialAiClassificationResult> {
    const cacheKey = `min_class_${params.questionText.trim().slice(0, 100)}`;
    if (classificationCache.has(cacheKey)) {
      return classificationCache.get(cacheKey);
    }

    const response = await fetch('/api/ai/learning/classify-ministerial', {
      method: 'POST',
      headers: await getAiAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'فشل تصنيف السؤال الوزاري بواسطة الذكاء الاصطناعي');
    }

    const data: MinisterialAiClassificationResult = await response.json();
    classificationCache.set(cacheKey, data);
    return data;
  },

  // 2. AI Flashcard Vision Classification & Metadata Extraction
  async classifyFlashcardImage(params: {
    imageBase64: string;
    mimeType?: string;
    availableChapters?: Array<{ id: string; title: string }>;
  }): Promise<FlashcardAiClassification> {
    const cacheKey = `fc_class_${params.imageBase64.slice(0, 80)}`;
    if (classificationCache.has(cacheKey)) {
      return classificationCache.get(cacheKey);
    }

    const response = await fetch('/api/ai/learning/flashcard/classify-image', {
      method: 'POST',
      headers: await getAiAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'فشل تصنيف واستخراج بيانات صورة البطاقة');
    }

    const data: FlashcardAiClassification = await response.json();
    classificationCache.set(cacheKey, data);
    return data;
  },

  // 3. AI Textbook Page Linking & Concept Extraction
  async linkTextbookPage(params: {
    pageNumber: number;
    extractedText?: string;
    textbookTitle?: string;
    availableChapters?: Array<{ id: string; title: string }>;
    availableLessons?: Array<{ id: string; title: string; chapterId?: string }>;
  }): Promise<TextbookPageAiLinking> {
    const cacheKey = `tb_link_${params.pageNumber}_${(params.extractedText || '').slice(0, 60)}`;
    if (classificationCache.has(cacheKey)) {
      return classificationCache.get(cacheKey);
    }

    const response = await fetch('/api/ai/learning/textbook/link-page', {
      method: 'POST',
      headers: await getAiAuthHeaders(),
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || 'فشل تحليل وربط صفحة الكتاب');
    }

    const data: TextbookPageAiLinking = await response.json();
    classificationCache.set(cacheKey, data);
    return data;
  },

  // 4. Scanned / Image-Only Textbook Page OCR via Gemini Vision
  async ocrTextbookPage(params: {
    pageNumber: number;
    imageBase64: string;
    mimeType?: string;
    textbookTitle?: string;
  }): Promise<{
    isLegible: boolean;
    legibilityConfidence: number;
    extractedText: string;
    heading?: string;
    summary?: string;
    detectedPrintedPageNumber?: number | null;
    extractedFormulas?: string[];
    warningMessage?: string;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 65000);
    try {
      const response = await fetch('/api/ai/learning/textbook/ocr-page', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.warningMessage || err.error || 'فشل التعرف البصري (OCR) على صفحة الكتاب المصورة');
      }

      return await response.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة الاتصال بالخادم أثناء التعرف البصري (OCR) على الصفحة.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  // 5. Extract Ministerial Questions + Complete Model Solutions from PDF(s)
  async extractMinisterialFromPdfs(params: {
    questionsFile?: {
      fileName: string;
      totalPages?: number;
      pdfBase64?: string;
      pagesSample?: Array<{ pageNumber: number; text: string; imageBase64?: string; mimeType?: string }>;
    };
    solutionsFile?: {
      fileName: string;
      totalPages?: number;
      pdfBase64?: string;
      pagesSample?: Array<{ pageNumber: number; text: string; imageBase64?: string; mimeType?: string }>;
    };
    defaultYear?: number;
    defaultRound?: string;
    subjectName?: string;
    gradeLabel?: string;
    availableChapters?: Array<{ id: string; title: string }>;
    availableLessons?: Array<{ id: string; title: string; chapterId?: string }>;
  }): Promise<{
    documentSummary: string;
    detectedYear: number;
    detectedRound: string;
    totalExtracted: number;
    questions: Array<{
      questionNumberLabel?: string;
      year: number;
      round: string;
      marks: number;
      questionText: string;
      questionType: 'essay' | 'multiple_choice' | 'numerical';
      options: string[];
      correctAnswer: string;
      solution: string;
      solutionSteps?: Array<{ stepNumber: number; explanation: string; math: string }>;
      topic: string;
      suggestedChapterId?: string;
      suggestedChapterTitle?: string;
      suggestedLessonId?: string;
      suggestedLessonTitle?: string;
      difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
      needsReview: boolean;
      extractionNotes?: string;
    }>;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 62000);
    try {
      const response = await fetch('/api/ai/learning/ministerial/extract-pdf', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'فشل استخلاص الأسئلة والحلول النموذجية من PDF.');
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة تحليل ملف PDF الوزاري. يرجى تحديد عدد أقل من الصفحات في الدفعة والمحاولة مجدداً.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  // 6. Auto-Build Complete Math Lesson + Practice Questions + Flashcards from Textbook PDF or Indexed Pages
  async generateLessonPackageFromPdf(params: {
    lessonTitle?: string;
    chapterTitle?: string;
    unitTitle?: string;
    subjectName?: string;
    gradeLabel?: string;
    pdfFile?: {
      fileName: string;
      totalPages?: number;
      pdfBase64?: string;
      pagesSample?: Array<{ pageNumber: number; text: string; imageBase64?: string; mimeType?: string }>;
    };
    textbookPages?: Array<{ pageNumber: number; printedPageNumber?: number; title?: string; extractedText: string }>;
    matchedMinisterials?: Array<{
      year?: number;
      round?: string;
      questionText: string;
      solution?: string;
    }>;
    generatePracticeQuestionsCount?: number;
    generateFlashcards?: boolean;
  }): Promise<{
    suggestedLessonTitle: string;
    lessonDescription: string;
    printedPageStart?: number;
    printedPageEnd?: number;
    textbookExcerpt: string;
    structuredContent: LessonStructuredContent;
    practiceQuestions: Array<AiGeneratedQuestion & { isMinisterial?: boolean; practiceLabel?: string }>;
    generatedFlashcards?: Array<{
      title: string;
      category: string;
      priority: 'high' | 'medium' | 'low';
      shortExplanation: string;
      whyIsItWrong: string;
      howToAvoid: string;
      whatToRemember: string;
      formulaOrLatex: string;
    }>;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 62000);
    try {
      const response = await fetch('/api/ai/learning/content-studio/generate-from-pdf', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'فشل بناء الدرس الذكي والتمارين من مصدر الكتاب.');
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة بناء الدرس التلقائي من PDF. جرب اختيار 4 إلى 8 صفحات للدرس الواحد.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  // 6b. Autonomous Pipeline Blueprint (Chapter / Lesson Map from Textbook Index or Indexed Pages)
  async generatePipelineBlueprint(params: {
    pdfFile?: {
      fileName: string;
      totalPages?: number;
      pdfBase64?: string;
      pagesSample?: Array<{ pageNumber: number; text: string; imageBase64?: string; mimeType?: string }>;
    };
    textbookPages?: Array<{ pageNumber: number; printedPageNumber?: number; title?: string; extractedText: string }>;
    availableChapters?: Array<{ id: string; title: string }>;
    availableLessons?: Array<{ id: string; title: string; chapterId?: string }>;
    subjectName?: string;
    gradeLabel?: string;
  }): Promise<PipelineBlueprintResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch('/api/ai/learning/pipeline/blueprint', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل خارطة الفصول والدروس من الكتاب.');
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة تحليل خارطة الكتاب. جرّب اختيار عدد أقل من الصفحات.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  // 7. Analyze & Plot Complex Textbook Equations Step-by-Step (Free gemini-4-hydrogen)
  async analyzeAndPlotTextbookEquation(params: {
    equation?: string;
    pageText?: string;
    pageNumber?: number;
    textbookTitle?: string;
    chapterTitle?: string;
    imageBase64?: string;
    mimeType?: string;
  }): Promise<EquationAnalysisResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55000);
    try {
      const response = await fetch('/api/ai/learning/analyze-graph-equation', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل ورسم المعادلة بالذكاء الاصطناعي.');
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة تحليل المعادلة. جرب تبسيط النص أو المحاولة مجدداً.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  // 8. Free AI Charts, Plots & Conceptual Diagrams Studio (gemini-4-hydrogen)
  async generateChartOrDiagram(params: {
    prompt: string;
    preferredMode?: 'auto' | 'math_function' | 'statistical' | 'flowchart' | 'mindmap';
  }): Promise<ChartDiagramResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch('/api/ai/learning/generate-chart-diagram', {
        method: 'POST',
        headers: await getAiAuthHeaders(),
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'تعذر توليد الرسم البياني أو المخطط.');
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('انتهت مهلة توليد الرسم البياني. حاول إعادة المحاولة.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
};

export interface EquationCurveSpec {
  id: string;
  label: string;
  kind: 'explicit' | 'parametric' | 'polar' | string;
  expression?: string;
  xExpression?: string;
  yExpression?: string;
  tMin?: number;
  tMax?: number;
  color: string;
  dashed?: boolean;
}

export interface EquationKeyPoint {
  label: string;
  x: number;
  y: number;
  kind: string;
}

export interface EquationAsymptote {
  orientation: 'vertical' | 'horizontal' | string;
  value: number;
  label: string;
}

export interface ComplexNumberPoint {
  label: string;
  re: number;
  im: number;
  color?: string;
}

export interface AnalyzedEquationItem {
  title: string;
  latex: string;
  plotType: 'cartesian_2d' | 'parametric' | 'polar' | 'complex_plane' | 'integral_area' | string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
  curves: EquationCurveSpec[];
  integralShade?: {
    enabled: boolean;
    curveExpression?: string;
    lowerExpression?: string;
    fromX?: number;
    toX?: number;
    label?: string;
  };
  keyPoints: EquationKeyPoint[];
  asymptotes?: EquationAsymptote[];
  complexNumbers?: ComplexNumberPoint[];
  domainAndRange: string;
  symmetryAndBehavior: string;
  commonMistakeWarning?: string;
  steps: Array<{
    stepNumber: number;
    title: string;
    explanation: string;
    formulaLatex?: string;
  }>;
}

export interface EquationAnalysisResult {
  summaryArabic: string;
  equations: AnalyzedEquationItem[];
}

export interface ChartDiagramResult {
  chartCategory: 'math_function' | 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'radar' | 'flowchart' | 'mindmap' | string;
  title: string;
  subtitle: string;
  explanationMarkdown: string;
  insights: string[];
  mathSpec?: {
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    xLabel?: string;
    yLabel?: string;
    curves: EquationCurveSpec[];
    keyPoints: EquationKeyPoint[];
  };
  statisticalSpec?: {
    xLabel?: string;
    yLabel?: string;
    series: Array<{ key: string; label: string; color: string }>;
    rows: Array<{ name: string; xNumeric?: number; val1: number; val2?: number; val3?: number }>;
  };
  diagramSpec?: {
    direction: 'TB' | 'LR' | 'RADIAL' | string;
    nodes: Array<{
      id: string;
      label: string;
      subtitle?: string;
      tier: number;
      nodeType: 'root' | 'process' | 'decision' | 'formula' | 'outcome' | string;
      color?: string;
    }>;
    edges: Array<{
      from: string;
      to: string;
      label?: string;
    }>;
  };
}

export interface PipelineBlueprintLesson {
  lessonTitle: string;
  suggestedLessonId?: string;
  pageStart: number;
  pageEnd: number;
  keyTopics: string[];
  estimatedMinutes: number;
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface PipelineBlueprintChapter {
  chapterTitle: string;
  suggestedChapterId?: string;
  lessons: PipelineBlueprintLesson[];
}

export interface PipelineBlueprintResult {
  textbookSummary: string;
  chapters: PipelineBlueprintChapter[];
}


