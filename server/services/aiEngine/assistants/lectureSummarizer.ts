import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  LectureSummarizerInput,
  LectureSummarizerOutput,
} from '../types';

const LECTURE_SUMMARIZER_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    overview: { type: Type.STRING },
    learningObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
    keyConcepts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          conceptTitle: { type: Type.STRING },
          explanation: { type: Type.STRING },
          formulaLatex: { type: Type.STRING },
          pageReference: { type: Type.INTEGER, nullable: true },
        },
        required: ['conceptTitle', 'explanation'],
      },
    },
    solvedTakeaways: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          idea: { type: Type.STRING },
          stepsSummary: { type: Type.STRING },
          resultLatex: { type: Type.STRING },
        },
        required: ['idea', 'stepsSummary'],
      },
    },
    ministerialFocusPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    commonTraps: { type: Type.ARRAY, items: { type: Type.STRING } },
    quickReviewChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
    hasSufficientSources: { type: Type.BOOLEAN },
    insufficientSourceNotice: { type: Type.STRING },
    citations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sourceId: { type: Type.STRING },
          sourceTitle: { type: Type.STRING },
          pageNumber: { type: Type.INTEGER },
        },
        required: ['sourceTitle'],
      },
    },
  },
  required: [
    'title',
    'overview',
    'learningObjectives',
    'keyConcepts',
    'solvedTakeaways',
    'ministerialFocusPoints',
    'commonTraps',
    'quickReviewChecklist',
    'hasSufficientSources',
    'citations',
  ],
};

export async function runLectureSummarizerAssistant(
  input: LectureSummarizerInput,
  actor: AiActorContext
): Promise<AiEngineResult<LectureSummarizerOutput>> {
  const lectureTitle = String(input?.lectureTitle || input?.context?.lessonTitle || input?.context?.chapterTitle || '').trim();
  const lectureText = String(input?.lectureText || input?.context?.pageText || '').trim();

  if (!lectureTitle && !lectureText && !input?.context?.lessonId && !input?.context?.chapterId && !input?.context?.educationalFileId) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى إدخال عنوان المحاضرة أو نصها أو اختيار درس/فصل من المنهج لتلخيصه.'
    );
  }
  if (lectureText.length > 25000) {
    throw new AiEngineError('INPUT_TOO_LONG', 400, 'نص المحاضرة طويل جداً، يرجى تقسيمه لأجزاء أصغر.');
  }

  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';
  const detailLevel = input.detailLevel || 'standard';

  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: مُلخِّص المحاضرات الذكي لمنهج الرياضيات للصف السادس العلمي العراقي.
${getDialectInstruction(dialect)}
مستوى التفصيل المطلوب: ${detailLevel === 'brief' ? 'ملخص مركز ومختصر' : detailLevel === 'comprehensive' ? 'تلخيص شامل ومفصل لجميع الحالات والأمثلة' : 'تلخيص متوازن ومنظم للمراجعة'}.

قواعد صارمة:
- استخرج الأفكار والقوانين والأمثلة من نص المحاضرة المرفق ومن [RAG_SOURCES] فقط.
- لا تخترع مواضيع غير واردة في المحاضرة أو مصادر المنهج.
- اربط كل مفهوم برقم الصفحة الحقيقي pageReference إذا كان موجوداً في [RAG_SOURCES] وإلا اجعله null.`;

  const ctx = input.context || {};
  const ragQuery = [lectureTitle, lectureText.slice(0, 350), ctx.chapterTitle || '', ctx.lessonTitle || '']
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, LectureSummarizerOutput>({
    assistantId: 'lecture_summarizer',
    actor,
    dialect,
    ragQuery,
    curriculumContext: ctx,
    systemInstruction,
    responseSchema: LECTURE_SUMMARIZER_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
    buildContents: ({ ragBlock, resolvedContext, sanitize }) => {
      const prompt = [
        lectureTitle ? `عنوان المحاضرة المطلوب تلخيصها: ${sanitize(lectureTitle)}` : '',
        resolvedContext.chapterTitle ? `الفصل: ${resolvedContext.chapterTitle}` : '',
        ragBlock,
        lectureText ? `[نص المحاضرة المرسل من المستخدم]\n${sanitize(lectureText.slice(0, 14000))}` : '',
        'قم بإنشاء ملخص منظم وسهل القراءة مع الأهداف التعليمية والمفاهيم الأساسية والقوانين والأخطاء الشائعة ونقاط التركيز الوزارية.',
      ]
        .filter(Boolean)
        .join('\n\n');

      return [{ role: 'user', parts: [{ text: prompt }] }];
    },
    mapAndGroundResult: ({ raw, sources, scrubPageNumbers }) => {
      const validPages = new Set(
        sources
          .flatMap((s) => [s.pageNumber, s.printedPageNumber, s.pdfPageNumber])
          .filter((p): p is number => typeof p === 'number' && p > 0)
      );

      const hasSufficientSources =
        (sources.length > 0 || lectureText.length >= 40) && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          title: scrubPageNumbers(String(raw?.title || lectureTitle || 'ملخص المحاضرة')),
          overview: scrubPageNumbers(String(raw?.overview || '')),
          learningObjectives: Array.isArray(raw?.learningObjectives)
            ? raw.learningObjectives.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          keyConcepts: Array.isArray(raw?.keyConcepts)
            ? raw.keyConcepts.map((k: any) => ({
                conceptTitle: scrubPageNumbers(String(k?.conceptTitle || '')),
                explanation: scrubPageNumbers(String(k?.explanation || '')),
                formulaLatex: k?.formulaLatex ? String(k.formulaLatex) : undefined,
                pageReference:
                  typeof k?.pageReference === 'number' && validPages.has(k.pageReference)
                    ? k.pageReference
                    : null,
              }))
            : [],
          solvedTakeaways: Array.isArray(raw?.solvedTakeaways)
            ? raw.solvedTakeaways.map((t: any) => ({
                idea: scrubPageNumbers(String(t?.idea || '')),
                stepsSummary: scrubPageNumbers(String(t?.stepsSummary || '')),
                resultLatex: t?.resultLatex ? String(t.resultLatex) : undefined,
              }))
            : [],
          ministerialFocusPoints: Array.isArray(raw?.ministerialFocusPoints)
            ? raw.ministerialFocusPoints.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          commonTraps: Array.isArray(raw?.commonTraps)
            ? raw.commonTraps.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          quickReviewChecklist: Array.isArray(raw?.quickReviewChecklist)
            ? raw.quickReviewChecklist.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          hasSufficientSources,
          insufficientSourceNotice: !hasSufficientSources
            ? scrubPageNumbers(String(raw?.insufficientSourceNotice || '')) || undefined
            : undefined,
        },
        rawCitations: Array.isArray(raw?.citations) ? raw.citations : [],
        hasSufficientSources,
      };
    },
  });
}
