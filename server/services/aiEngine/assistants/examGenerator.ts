import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  ExamGeneratorInput,
  ExamGeneratorOutput,
} from '../types';

const EXAM_GENERATOR_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    examTitle: { type: Type.STRING },
    durationMinutes: { type: Type.INTEGER },
    totalMarks: { type: Type.INTEGER },
    instructions: { type: Type.ARRAY, items: { type: Type.STRING } },
    distributionSummary: { type: Type.STRING },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.INTEGER },
          branchLabel: { type: Type.STRING },
          topic: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          marks: { type: Type.INTEGER },
          questionType: { type: Type.STRING },
          questionText: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          sourcePageReference: { type: Type.INTEGER, nullable: true },
          finalAnswerLatex: { type: Type.STRING },
          solutionSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                formulaLatex: { type: Type.STRING },
              },
              required: ['stepNumber', 'explanation'],
            },
          },
          markingRubric: { type: Type.STRING },
        },
        required: [
          'questionNumber',
          'branchLabel',
          'topic',
          'difficulty',
          'marks',
          'questionType',
          'questionText',
          'options',
        ],
      },
    },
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
    'examTitle',
    'durationMinutes',
    'totalMarks',
    'instructions',
    'distributionSummary',
    'questions',
    'hasSufficientSources',
    'citations',
  ],
};

export async function runExamGeneratorAssistant(
  input: ExamGeneratorInput,
  actor: AiActorContext
): Promise<AiEngineResult<ExamGeneratorOutput>> {
  const isStaff = actor.role === 'teacher' || actor.role === 'admin';
  const maxQuestions = isStaff ? 12 : 8;
  const questionCount = Math.min(maxQuestions, Math.max(1, Math.round(Number(input?.questionCount || 4))));
  const totalMarks = Math.min(200, Math.max(10, Math.round(Number(input?.totalMarks || 100))));
  const includeSolutions = input.includeSolutions !== false;

  const chapterTitles = (input.chapterTitles || []).map((c) => String(c).trim()).filter(Boolean);
  const topics = (input.topics || []).map((t) => String(t).trim()).filter(Boolean);
  const hasScope =
    chapterTitles.length > 0 ||
    topics.length > 0 ||
    Boolean(input.context?.chapterId) ||
    Boolean(input.context?.chapterTitle) ||
    Boolean(input.context?.lessonId) ||
    Boolean(input.context?.lessonTitle);

  if (!hasScope) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى تحديد فصل واحد على الأقل أو مواضيع الامتحان لتوليد الأسئلة.'
    );
  }

  const dialect: AiDialectMode = input.dialect || 'formal_arabic';
  const examMode: ExamGeneratorOutput['examMode'] = isStaff
    ? 'official_staff_blueprint'
    : 'student_self_practice';

  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: مولد الامتحانات المتخصص بمادة الرياضيات للصف السادس العلمي العراقي.
${getDialectInstruction(dialect)}
الوضع الحالي: ${isStaff ? 'إعداد ورقة امتحان رسمية للمدرس/الإدارة مع سلم توزيع الدرجات والحل النموذجي' : 'توليد اختبار تدريبي ذاتي للطالب'}.

مواصفات الورقة الامتحانية:
- عدد الأسئلة المطلوب: ${questionCount} سؤال/فرع بالضبط.
- مجموع الدرجات الكلي: ${totalMarks} درجة (تأكد أن مجموع marks للأسئلة يساوي ${totalMarks} أو قريب جداً ومتوازن).
- مستوى الصعوبة: ${input.difficultyMix || 'balanced_ministerial'}.
- اكتب نص السؤال بالصيغة العراقية الوزارية الواضحة مع معادلات LaTeX سليمة.
- ${includeSolutions ? 'قدّم الحل النموذجي التفصيلي بالخطوات في solutionSteps و finalAnswerLatex.' : 'اجعل solutionSteps فارغة.'}
- اربط sourcePageReference فقط بأرقام الصفحات الموجودة في [RAG_SOURCES] وإلا اجعلها null.`;

  const ctx = {
    ...(input.context || {}),
    chapterId: input.context?.chapterId || input.chapterIds?.[0],
    chapterTitle: input.context?.chapterTitle || chapterTitles[0],
  };

  const ragQuery = [
    input.examTitle || '',
    ...chapterTitles,
    ...topics,
    ctx.lessonTitle || '',
  ]
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, ExamGeneratorOutput>({
    assistantId: 'exam_generator',
    actor,
    dialect,
    ragQuery,
    curriculumContext: ctx,
    includeExamOnlyForStaff: isStaff,
    systemInstruction,
    responseSchema: EXAM_GENERATOR_SCHEMA,
    thinkingLevel: ThinkingLevel.MEDIUM,
    maxOutputTokens: 6500,
    buildContents: ({ ragBlock, ministerialSamples, sanitize }) => {
      const sampleText =
        ministerialSamples.length > 0
          ? `[نماذج وزارية مسترجعة من القاعدة للاستئناس بالصياغة]\n${ministerialSamples
              .slice(0, 4)
              .map((m, idx) => `${idx + 1}. (${m.ministerialYear || m.year || 'وزاري'}) ${sanitize(String(m.questionText || '').slice(0, 300))}`)
              .join('\n')}`
          : '';

      const prompt = [
        ragBlock,
        sampleText,
        `[مواصفات الامتحان المطلوب]`,
        input.examTitle ? `العنوان: ${sanitize(input.examTitle)}` : '',
        chapterTitles.length ? `الفصول المشمولة: ${chapterTitles.map(sanitize).join('، ')}` : '',
        topics.length ? `المواضيع المحددة: ${topics.map(sanitize).join('، ')}` : '',
        `عدد الأسئلة: ${questionCount} | مجموع الدرجات: ${totalMarks} | إرفاق الحل النموذجي: ${includeSolutions ? 'نعم' : 'لا'}`,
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

      const questions = (Array.isArray(raw?.questions) ? raw.questions : [])
        .slice(0, maxQuestions)
        .map((q: any, idx: number) => {
          const diff = q?.difficulty === 'easy' || q?.difficulty === 'hard' ? q.difficulty : 'medium';
          const qType =
            q?.questionType === 'multiple_choice' || q?.questionType === 'proof' || q?.questionType === 'numerical'
              ? q.questionType
              : 'essay';

          return {
            questionNumber: Number(q?.questionNumber || idx + 1),
            branchLabel: String(q?.branchLabel || (idx % 2 === 0 ? 'أ' : 'ب')),
            topic: scrubPageNumbers(String(q?.topic || topics[0] || chapterTitles[0] || 'الرياضيات')),
            difficulty: diff as 'easy' | 'medium' | 'hard',
            marks: Math.max(1, Math.round(Number(q?.marks || Math.round(totalMarks / questionCount)))),
            questionType: qType as 'essay' | 'multiple_choice' | 'proof' | 'numerical',
            questionText: scrubPageNumbers(String(q?.questionText || '')),
            options: Array.isArray(q?.options) ? q.options.map((o: any) => String(o)) : [],
            sourcePageReference:
              typeof q?.sourcePageReference === 'number' && validPages.has(q.sourcePageReference)
                ? q.sourcePageReference
                : null,
            finalAnswerLatex: includeSolutions && q?.finalAnswerLatex ? String(q.finalAnswerLatex) : undefined,
            solutionSteps:
              includeSolutions && Array.isArray(q?.solutionSteps)
                ? q.solutionSteps.map((s: any, sIdx: number) => ({
                    stepNumber: Number(s?.stepNumber || sIdx + 1),
                    explanation: scrubPageNumbers(String(s?.explanation || '')),
                    formulaLatex: s?.formulaLatex ? String(s.formulaLatex) : undefined,
                  }))
                : undefined,
            markingRubric: isStaff && q?.markingRubric ? scrubPageNumbers(String(q.markingRubric)) : undefined,
          };
        });

      const hasSufficientSources = sources.length > 0 && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          examTitle: scrubPageNumbers(
            String(raw?.examTitle || input.examTitle || 'نموذج امتحان الرياضيات - السادس العلمي')
          ),
          examMode,
          durationMinutes: Math.max(15, Math.round(Number(raw?.durationMinutes || questionCount * 15))),
          totalMarks,
          instructions: Array.isArray(raw?.instructions)
            ? raw.instructions.map((x: any) => scrubPageNumbers(String(x)))
            : ['أجب عن جميع الأسئلة مع توضيح خطوات الحل كاملة.'],
          questions,
          distributionSummary: scrubPageNumbers(String(raw?.distributionSummary || '')),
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
