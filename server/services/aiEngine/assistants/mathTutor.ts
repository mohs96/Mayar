import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  MathTutorInput,
  MathTutorOutput,
} from '../types';

const MATH_TUTOR_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    greeting: { type: Type.STRING },
    directAnswerSummary: { type: Type.STRING },
    conceptExplanation: { type: Type.STRING },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stepNumber: { type: Type.INTEGER },
          title: { type: Type.STRING },
          explanation: { type: Type.STRING },
          formulaLatex: { type: Type.STRING },
        },
        required: ['stepNumber', 'title', 'explanation'],
      },
    },
    finalResultLatex: { type: Type.STRING },
    keyFormulasUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
    hints: { type: Type.ARRAY, items: { type: Type.STRING } },
    ministerialTip: { type: Type.STRING },
    comprehensionCheck: {
      type: Type.OBJECT,
      properties: {
        question: { type: Type.STRING },
        expectedHint: { type: Type.STRING },
      },
      required: ['question', 'expectedHint'],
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
    'greeting',
    'directAnswerSummary',
    'conceptExplanation',
    'steps',
    'keyFormulasUsed',
    'hints',
    'hasSufficientSources',
    'citations',
  ],
};

function getTeachingStyleNote(style: MathTutorInput['teachingStyle']): string {
  switch (style) {
    case 'socratic':
      return 'اتبع الأسلوب السقراطي: وجّه الطالب خطوة بخطوة مع تلميحات وسؤال استكشافي قبل إعطاء الناتج النهائي.';
    case 'concise_ministerial':
      return 'اعتمد أسلوب الحل الوزاري النموذجي المركز خطوة بخطوة كما يُعتمد في التصحيح الوزاري.';
    case 'detailed_beginner':
      return 'اشرح كل انتقالة جبرية وحسابية بالتفصيل الممل للمبتدئين مع تنبيه واضح عند كل خطوة.';
    default:
      return 'قدّم شرحاً تفاعلياً متدرجاً يوضح الفكرة أولاً ثم يفصّل خطوات الحل الرياضي مع القوانين.';
  }
}

export async function runMathTutorAssistant(
  input: MathTutorInput,
  actor: AiActorContext
): Promise<AiEngineResult<MathTutorOutput>> {
  const question = String(input?.question || '').trim();
  const hasImage = Boolean(input?.imageBase64 && input.imageBase64.length > 50);

  if (!question && !hasImage) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى كتابة السؤال الرياضي أو إرفاق صورة المسألة ليشرحها مدرس الرياضيات الذكي.'
    );
  }
  if (question.length > 5000) {
    throw new AiEngineError('INPUT_TOO_LONG', 400, 'طول السؤال يتجاوز الحد المسموح به.');
  }

  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';
  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: مدرس الرياضيات الذكي للصف السادس الإعدادي العلمي في العراق.
${getDialectInstruction(dialect)}
${getTeachingStyleNote(input.teachingStyle)}

تعليمات الإخراج:
- قدّم تحية قصيرة ومشجعة في greeting.
- اكتب ملخصاً مباشراً للفكرة في directAnswerSummary.
- اشرح المفهوم الأساسي في conceptExplanation.
- فصّل الحل إلى خطوات مرقمة واضحة في steps (كل خطوة فيها title و explanation و formulaLatex بصيغة LaTeX).
- ضع الناتج النهائي إن وجد في finalResultLatex.
- اذكر المصادر المطابقة من [RAG_SOURCES] فقط مع أرقام الصفحات عند توفرها.`;

  const ctx = input.context || {};
  const ragQuery = [
    question,
    ctx.chapterTitle || '',
    ctx.lessonTitle || '',
    ctx.pageText ? ctx.pageText.slice(0, 200) : '',
  ]
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, MathTutorOutput>({
    assistantId: 'math_tutor',
    actor,
    dialect,
    ragQuery,
    curriculumContext: ctx,
    systemInstruction,
    responseSchema: MATH_TUTOR_SCHEMA,
    thinkingLevel: ThinkingLevel.MEDIUM,
    buildContents: ({ ragBlock, resolvedContext, sanitize }) => {
      const historyLines = (input.conversationHistory || [])
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'الطالب' : 'المدرس'}: ${sanitize(String(m.content || '').slice(0, 600))}`)
        .join('\n');

      const contextHeader = [
        resolvedContext.chapterTitle ? `الفصل: ${resolvedContext.chapterTitle}` : '',
        resolvedContext.lessonTitle ? `الدرس: ${resolvedContext.lessonTitle}` : '',
        resolvedContext.printedPageNumber || resolvedContext.pageNumber
          ? `رقم الصفحة المحددة: ${resolvedContext.printedPageNumber || resolvedContext.pageNumber}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const userPrompt = [
        contextHeader ? `[سياق الطالب]\n${contextHeader}` : '',
        historyLines ? `[سجل المحادثة السابق (منزوع الهوية)]\n${historyLines}` : '',
        ragBlock,
        `[سؤال الطالب الحالي]\n${sanitize(question || 'يرجى حل وشرح المسألة المرفقة في الصورة خطوة بخطوة.')}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const parts: any[] = [{ text: userPrompt }];
      if (hasImage && input.imageBase64) {
        parts.push({
          inlineData: {
            mimeType: input.mimeType || 'image/jpeg',
            data: input.imageBase64.replace(/^data:[^;]+;base64,/, ''),
          },
        });
      }

      return [{ role: 'user', parts }];
    },
    mapAndGroundResult: ({ raw, sources, scrubPageNumbers }) => {
      const steps = Array.isArray(raw?.steps)
        ? raw.steps.map((st: any, idx: number) => ({
            stepNumber: Number(st?.stepNumber || idx + 1),
            title: scrubPageNumbers(String(st?.title || `الخطوة ${idx + 1}`)),
            explanation: scrubPageNumbers(String(st?.explanation || '')),
            formulaLatex: st?.formulaLatex ? String(st.formulaLatex) : undefined,
          }))
        : [];

      const hasSufficientSources = sources.length > 0 && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          greeting: String(raw?.greeting || 'أهلاً بك يا بطل في درس الرياضيات!'),
          directAnswerSummary: scrubPageNumbers(String(raw?.directAnswerSummary || '')),
          conceptExplanation: scrubPageNumbers(String(raw?.conceptExplanation || '')),
          steps,
          finalResultLatex: raw?.finalResultLatex ? String(raw.finalResultLatex) : undefined,
          keyFormulasUsed: Array.isArray(raw?.keyFormulasUsed)
            ? raw.keyFormulasUsed.map((f: any) => String(f))
            : [],
          hints: Array.isArray(raw?.hints) ? raw.hints.map((h: any) => scrubPageNumbers(String(h))) : [],
          ministerialTip: raw?.ministerialTip ? scrubPageNumbers(String(raw.ministerialTip)) : undefined,
          comprehensionCheck: raw?.comprehensionCheck?.question
            ? {
                question: scrubPageNumbers(String(raw.comprehensionCheck.question)),
                expectedHint: scrubPageNumbers(String(raw.comprehensionCheck.expectedHint || '')),
              }
            : undefined,
          hasSufficientSources,
          insufficientSourceNotice: !hasSufficientSources
            ? scrubPageNumbers(String(raw?.insufficientSourceNotice || '')) || undefined
            : undefined,
        },
        rawCitations: Array.isArray(raw?.citations) ? raw.citations : [],
        hasSufficientSources,
        insufficientSourceNotice: raw?.insufficientSourceNotice
          ? String(raw.insufficientSourceNotice)
          : undefined,
      };
    },
  });
}
