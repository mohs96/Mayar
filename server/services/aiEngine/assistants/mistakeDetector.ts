import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  MathMistakeCategory,
  MistakeDetectorInput,
  MistakeDetectorOutput,
} from '../types';

const MISTAKE_DETECTOR_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    isLegible: { type: Type.BOOLEAN },
    isCorrect: { type: Type.BOOLEAN },
    scoreEstimatePercent: { type: Type.INTEGER },
    errorStepNumber: { type: Type.INTEGER, nullable: true },
    mistakeCategory: { type: Type.STRING },
    diagnosisArabic: { type: Type.STRING },
    whyMistakeHappened: { type: Type.STRING },
    correctedStepLatex: { type: Type.STRING },
    fullCorrectedSteps: {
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
    encouragementAndTip: { type: Type.STRING },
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
    'isLegible',
    'isCorrect',
    'scoreEstimatePercent',
    'mistakeCategory',
    'diagnosisArabic',
    'whyMistakeHappened',
    'correctedStepLatex',
    'fullCorrectedSteps',
    'encouragementAndTip',
    'hasSufficientSources',
    'citations',
  ],
};

const VALID_CATEGORIES = new Set<MathMistakeCategory>([
  'None',
  'Conceptual',
  'Procedural',
  'SignError',
  'Calculation',
  'Notation',
  'FormulaMisapplication',
  'IncompleteSolution',
  'UnreadableImage',
]);

export async function runMistakeDetectorAssistant(
  input: MistakeDetectorInput,
  actor: AiActorContext
): Promise<AiEngineResult<MistakeDetectorOutput>> {
  const problemText = String(input?.problemText || '').trim();
  const studentSolutionText = String(input?.studentSolutionText || '').trim();
  const hasImage = Boolean(input?.imageBase64 && input.imageBase64.length > 50);

  if (!problemText) {
    throw new AiEngineError('INVALID_INPUT', 400, 'يرجى كتابة نص المسألة الرياضية أولاً.');
  }
  if (!studentSolutionText && !hasImage) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى كتابة خطوات حل الطالب أو إرفاق صورة ورقة الحل لفحص الأخطاء.'
    );
  }

  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';
  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: كاشف الأخطاء الرياضية ومُصحح الحلول الذكي لمنهج الرياضيات للسادس العلمي العراقي.
${getDialectInstruction(dialect)}

بروتوكول كشف الأخطاء:
1. إذا كانت هناك صورة مرفقة للحل وكانت غير واضحة أو مقطوعة، اجعل isLegible = false و mistakeCategory = "UnreadableImage" واطلب إعادة التصوير بوضوح دون تخمين أرقام غير مقروءة.
2. افحص خطوات حل الطالب سطراً بسطر بدقة رياضية.
3. إذا كان الحل صحيحاً بالكامل (مع مراعاة الطرق الوزارية البديلة الصحيحة)، اجعل isCorrect = true و errorStepNumber = null و mistakeCategory = "None" و scoreEstimatePercent = 100.
4. عند وجود خطأ، حدد رقم الخطوة الأولى التي حدث فيها الخطأ في errorStepNumber وصنّفه ضمن أحد التصنيفات: Conceptual, Procedural, SignError, Calculation, Notation, FormulaMisapplication, IncompleteSolution.
5. اشرح الخطأ بوضوح (whyMistakeHappened)، وأعطِ التصحيح الرياضي بصيغة LaTeX في correctedStepLatex، وأكمل خطوات الحل الصحيح في fullCorrectedSteps.`;

  const ctx = input.context || {};
  const ragQuery = [problemText, ctx.chapterTitle || '', ctx.lessonTitle || ''].filter(Boolean).join(' ');

  return executeAssistantPipeline<any, MistakeDetectorOutput>({
    assistantId: 'mistake_detector',
    actor,
    dialect,
    ragQuery,
    curriculumContext: ctx,
    systemInstruction,
    responseSchema: MISTAKE_DETECTOR_SCHEMA,
    thinkingLevel: ThinkingLevel.MEDIUM,
    buildContents: ({ ragBlock, sanitize }) => {
      const textPrompt = [
        ragBlock,
        `[نص المسألة]\n${sanitize(problemText)}`,
        input.expectedFinalAnswer
          ? `[الجواب النهائي المرجعي]\n${sanitize(input.expectedFinalAnswer)}`
          : '',
        `[حل الطالب]\n${sanitize(studentSolutionText || 'مرفق في صورة ورقة الحل.')}`,
        'افحص الحل بدقة واستخرج موضع الخطأ إن وجد أو أكّد صحة الحل.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const parts: any[] = [{ text: textPrompt }];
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
      const catRaw = String(raw?.mistakeCategory || 'Conceptual') as MathMistakeCategory;
      const mistakeCategory: MathMistakeCategory = VALID_CATEGORIES.has(catRaw) ? catRaw : 'Conceptual';
      const isLegible = raw?.isLegible !== false;
      const isCorrect = isLegible && Boolean(raw?.isCorrect);
      const hasSufficientSources = sources.length > 0 && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          isLegible,
          isCorrect,
          scoreEstimatePercent: Math.min(100, Math.max(0, Math.round(Number(raw?.scoreEstimatePercent ?? (isCorrect ? 100 : 0))))),
          errorStepNumber:
            typeof raw?.errorStepNumber === 'number' && raw.errorStepNumber > 0
              ? raw.errorStepNumber
              : null,
          mistakeCategory: isCorrect ? 'None' : mistakeCategory,
          diagnosisArabic: scrubPageNumbers(String(raw?.diagnosisArabic || '')),
          whyMistakeHappened: scrubPageNumbers(String(raw?.whyMistakeHappened || '')),
          correctedStepLatex: String(raw?.correctedStepLatex || ''),
          fullCorrectedSteps: Array.isArray(raw?.fullCorrectedSteps)
            ? raw.fullCorrectedSteps.map((s: any, idx: number) => ({
                stepNumber: Number(s?.stepNumber || idx + 1),
                title: scrubPageNumbers(String(s?.title || `الخطوة ${idx + 1}`)),
                explanation: scrubPageNumbers(String(s?.explanation || '')),
                formulaLatex: s?.formulaLatex ? String(s.formulaLatex) : undefined,
              }))
            : [],
          encouragementAndTip: scrubPageNumbers(String(raw?.encouragementAndTip || '')),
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
