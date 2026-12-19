import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import { loadAnonymizedStudentMetrics } from '../studentPerformanceLoader';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  RevisionPlanInput,
  RevisionPlanOutput,
} from '../types';

const REVISION_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    planTitle: { type: Type.STRING },
    strategySummary: { type: Type.STRING },
    prioritizedWeakTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
    schedule: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          dayNumber: { type: Type.INTEGER },
          title: { type: Type.STRING },
          focusChapters: { type: Type.ARRAY, items: { type: Type.STRING } },
          estimatedMinutes: { type: Type.INTEGER },
          studyTasks: { type: Type.ARRAY, items: { type: Type.STRING } },
          practiceGoal: { type: Type.STRING },
          formulasToMemorize: { type: Type.ARRAY, items: { type: Type.STRING } },
          selfTestCheck: { type: Type.STRING },
        },
        required: [
          'dayNumber',
          'title',
          'focusChapters',
          'estimatedMinutes',
          'studyTasks',
          'practiceGoal',
          'formulasToMemorize',
          'selfTestCheck',
        ],
      },
    },
    ministerialExamTips: { type: Type.ARRAY, items: { type: Type.STRING } },
    burnoutPreventionTip: { type: Type.STRING },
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
    'planTitle',
    'strategySummary',
    'prioritizedWeakTopics',
    'schedule',
    'ministerialExamTips',
    'burnoutPreventionTip',
    'hasSufficientSources',
    'citations',
  ],
};

export async function runRevisionPlanAssistant(
  input: RevisionPlanInput,
  actor: AiActorContext
): Promise<AiEngineResult<RevisionPlanOutput>> {
  const daysAvailable = Math.round(Number(input?.daysAvailable || 7));
  const dailyStudyHours = Number(input?.dailyStudyHours || 2.5);

  if (!Number.isFinite(daysAvailable) || daysAvailable < 1 || daysAvailable > 120) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى تحديد عدد أيام مراجعة صحيح بين 1 و 120 يوماً.'
    );
  }
  if (!Number.isFinite(dailyStudyHours) || dailyStudyHours < 0.5 || dailyStudyHours > 12) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى تحديد عدد ساعات الدراسة اليومية بين 0.5 و 12 ساعة.'
    );
  }

  const planType = input.planType || 'comprehensive_review';
  const targetChapters = (input.targetChapters || []).map((c) => String(c).trim()).filter(Boolean);

  // Optionally include student's own anonymized performance data (zero PII!)
  const anonymizedMetrics =
    input.useMyPerformanceData !== false
      ? await loadAnonymizedStudentMetrics(actor.uid, actor.knownPiiValues || []).catch(() => null)
      : null;

  const scheduleDayCount = Math.min(daysAvailable, 14);
  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';

  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: مساعد إنشاء خطط المراجعة الذكية لطلبة السادس العلمي العراقي.
${getDialectInstruction(dialect)}

تعليمات التخطيط:
- أنشئ خطة عملية واقعية تتناسب مع ${daysAvailable} يوماً وبمعدل ${dailyStudyHours} ساعة يومياً (${Math.round(dailyStudyHours * 60)} دقيقة).
- اجعل مصفوفة schedule تحتوي على ${scheduleDayCount} يوماً تفصيلياً (وإذا كانت الأيام الكلية أكبر من ${scheduleDayCount} فوضّح آلية تكرار الدورة في strategySummary).
- قدّم مهام محددة (مراجعة قانون، حل أسئلة الكتاب، حل أسئلة وزارية، اختبار ذاتي) بدون عموميات فارغة.
- أعطِ أولوية للمواضيع الضعيفة الموجودة في [ANONYMIZED_WEAKNESSES] إن وُجدت.`;

  const ragQuery = [
    ...targetChapters,
    ...(anonymizedMetrics?.weakTopics.map((w) => w.topic) || []),
    'السادس العلمي خطة مراجعة الرياضيات',
  ]
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, RevisionPlanOutput>({
    assistantId: 'revision_plan_assistant',
    actor,
    dialect,
    ragQuery,
    curriculumContext: input.context || {},
    systemInstruction,
    responseSchema: REVISION_PLAN_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 6000,
    buildContents: ({ ragBlock, sanitize }) => {
      const weaknessesJson = anonymizedMetrics
        ? sanitize(
            JSON.stringify({
              weakTopics: anonymizedMetrics.weakTopics,
              recurringMistakePatterns: anonymizedMetrics.recurringMistakePatterns.slice(0, 5),
              masteredTopics: anonymizedMetrics.masteredTopics.slice(0, 5),
            })
          )
        : 'غير مفعلة أو غير متوفرة بعد';

      const prompt = [
        ragBlock,
        `[معطيات خطة المراجعة]`,
        `نوع الخطة: ${planType} | عدد الأيام: ${daysAvailable} | الساعات اليومية: ${dailyStudyHours}`,
        input.examDateLabel ? `موعد الامتحان المستهدف: ${sanitize(input.examDateLabel)}` : '',
        targetChapters.length > 0
          ? `الفصول المستهدفة: ${targetChapters.map(sanitize).join('، ')}`
          : 'الفصول المستهدفة: المنهج الكامل للسادس العلمي العراقي',
        `[ANONYMIZED_WEAKNESSES - نقاط الضعف منزوعة الهوية]\n${weaknessesJson}`,
        'صمّم جدول المراجعة اليومي المتوازن الآن.',
      ]
        .filter(Boolean)
        .join('\n\n');

      return [{ role: 'user', parts: [{ text: prompt }] }];
    },
    mapAndGroundResult: ({ raw, sources, scrubPageNumbers }) => {
      const hasSufficientSources = sources.length > 0 && Boolean(raw?.hasSufficientSources ?? true);
      const schedule = (Array.isArray(raw?.schedule) ? raw.schedule : [])
        .slice(0, 14)
        .map((day: any, idx: number) => ({
          dayNumber: Number(day?.dayNumber || idx + 1),
          title: scrubPageNumbers(String(day?.title || `اليوم ${idx + 1}`)),
          focusChapters: Array.isArray(day?.focusChapters)
            ? day.focusChapters.map((c: any) => scrubPageNumbers(String(c)))
            : [],
          estimatedMinutes: Math.max(20, Math.round(Number(day?.estimatedMinutes || dailyStudyHours * 60))),
          studyTasks: Array.isArray(day?.studyTasks)
            ? day.studyTasks.map((t: any) => scrubPageNumbers(String(t)))
            : [],
          practiceGoal: scrubPageNumbers(String(day?.practiceGoal || '')),
          formulasToMemorize: Array.isArray(day?.formulasToMemorize)
            ? day.formulasToMemorize.map((f: any) => String(f))
            : [],
          selfTestCheck: scrubPageNumbers(String(day?.selfTestCheck || '')),
        }));

      return {
        data: {
          planTitle: scrubPageNumbers(String(raw?.planTitle || 'خطة المراجعة الذكية - السادس العلمي')),
          planType,
          totalDays: daysAvailable,
          dailyHoursTarget: dailyStudyHours,
          strategySummary: scrubPageNumbers(String(raw?.strategySummary || '')),
          prioritizedWeakTopics: Array.isArray(raw?.prioritizedWeakTopics)
            ? raw.prioritizedWeakTopics.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          schedule,
          ministerialExamTips: Array.isArray(raw?.ministerialExamTips)
            ? raw.ministerialExamTips.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          burnoutPreventionTip: scrubPageNumbers(String(raw?.burnoutPreventionTip || '')),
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
