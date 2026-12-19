import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import { loadAnonymizedStudentMetrics } from '../studentPerformanceLoader';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  StudentLevelAnalyzerInput,
  StudentLevelAnalyzerOutput,
} from '../types';

const STUDENT_LEVEL_ANALYZER_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    estimatedLevel: { type: Type.STRING },
    estimatedLevelArabic: { type: Type.STRING },
    readinessScorePercent: { type: Type.INTEGER },
    overallDiagnosis: { type: Type.STRING },
    strengths: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING },
          evidence: { type: Type.STRING },
        },
        required: ['topic', 'evidence'],
      },
    },
    weaknesses: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING },
          severity: { type: Type.STRING },
          diagnosis: { type: Type.STRING },
          recommendedAction: { type: Type.STRING },
        },
        required: ['topic', 'severity', 'diagnosis', 'recommendedAction'],
      },
    },
    recurringMistakeInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
    priorityChaptersToStudy: { type: Type.ARRAY, items: { type: Type.STRING } },
    next7DaysGoal: { type: Type.STRING },
    motivationalMessage: { type: Type.STRING },
    hasSufficientSources: { type: Type.BOOLEAN },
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
    'estimatedLevel',
    'estimatedLevelArabic',
    'readinessScorePercent',
    'overallDiagnosis',
    'strengths',
    'weaknesses',
    'recurringMistakeInsights',
    'priorityChaptersToStudy',
    'next7DaysGoal',
    'motivationalMessage',
    'hasSufficientSources',
    'citations',
  ],
};

export async function runStudentLevelAnalyzerAssistant(
  input: StudentLevelAnalyzerInput,
  actor: AiActorContext
): Promise<AiEngineResult<StudentLevelAnalyzerOutput>> {
  const requestedStudentId = String(input?.targetStudentId || '').trim();
  const isStaff = actor.role === 'teacher' || actor.role === 'admin';

  // Strict RBAC ownership protection: students can ONLY inspect their own analytics
  if (requestedStudentId && requestedStudentId !== actor.uid && !isStaff) {
    throw new AiEngineError(
      'FORBIDDEN_STUDENT_ANALYTICS',
      403,
      'غير مصرح لك بتحليل أو الاطلاع على بيانات مستوى طالب آخر.'
    );
  }

  const effectiveStudentId = isStaff && requestedStudentId ? requestedStudentId : actor.uid;

  // Load strictly anonymized metrics (0 PII sent to Gemini!)
  const anonymizedMetrics = await loadAnonymizedStudentMetrics(
    effectiveStudentId,
    actor.knownPiiValues || []
  );

  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';
  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: محلل مستوى الطالب الأكاديمي في منصة الرياضيات للسادس العلمي العراقي.
${getDialectInstruction(dialect)}

تعليمات التحليل الموضوعي والخصوصية:
- البيانات المرسلة لك منزوعة الهوية تماماً وتمثل إحصائيات الأداء الفعلية فقط.
- اعتمد فقط على الأرقام والمواضيع والأخطاء الفعلية المذكورة في [ANONYMIZED_STUDENT_METRICS].
- إذا كانت الإحصائيات تشير إلى طالب جديد لم يحل أسئلة بعد (questionsAnswered === 0)، اذكر بوضوح أن البيانات المبدئية غير كافية لقياس المستوى الفعلي وقدّم خطة تقييم تشخيصية أولية دون اختراع درجات أو أخطاء لم تحدث.
- estimatedLevel يجب أن يكون إحدى القيم: "beginner", "developing", "proficient", "advanced".
- وجّه نصائح عملية ومرتبطة بمواضيع المنهج في [RAG_SOURCES] إن توفرت.`;

  const ragQuery = [
    input.focusChapterTitle || '',
    ...anonymizedMetrics.weakTopics.map((w) => w.topic),
    ...anonymizedMetrics.masteredTopics.map((m) => m.topic),
    'السادس العلمي الرياضيات',
  ]
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, StudentLevelAnalyzerOutput>({
    assistantId: 'student_level_analyzer',
    actor,
    dialect,
    ragQuery,
    curriculumContext: input.context || {},
    systemInstruction,
    responseSchema: STUDENT_LEVEL_ANALYZER_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
    buildContents: ({ ragBlock, sanitize }) => {
      const anonymizedJson = sanitize(JSON.stringify(anonymizedMetrics, null, 2));
      const prompt = [
        ragBlock,
        input.focusChapterTitle ? `الفصل المستهدف بالتركيز: ${sanitize(input.focusChapterTitle)}` : '',
        `[ANONYMIZED_STUDENT_METRICS - إحصائيات أكاديمية بدون أي معلومات شخصية]\n${anonymizedJson}`,
        'قم بتشخيص المستوى التعليمي بدقة وحدد نقاط القوة والضعف وأولويات المراجعة للأيام السبعة القادمة.',
      ]
        .filter(Boolean)
        .join('\n\n');

      return [{ role: 'user', parts: [{ text: prompt }] }];
    },
    mapAndGroundResult: ({ raw, sources, scrubPageNumbers }) => {
      const validLevels = new Set(['beginner', 'developing', 'proficient', 'advanced']);
      const estimatedLevel = (
        validLevels.has(raw?.estimatedLevel) ? raw.estimatedLevel : 'developing'
      ) as StudentLevelAnalyzerOutput['estimatedLevel'];

      const hasSufficientSources = sources.length > 0 && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          estimatedLevel,
          estimatedLevelArabic: String(raw?.estimatedLevelArabic || 'متقدم تدريجياً'),
          readinessScorePercent: Math.min(
            100,
            Math.max(0, Math.round(Number(raw?.readinessScorePercent ?? anonymizedMetrics.overallAccuracyPercent ?? 0)))
          ),
          overallDiagnosis: scrubPageNumbers(String(raw?.overallDiagnosis || '')),
          strengths: Array.isArray(raw?.strengths)
            ? raw.strengths.map((s: any) => ({
                topic: scrubPageNumbers(String(s?.topic || '')),
                evidence: scrubPageNumbers(String(s?.evidence || '')),
              }))
            : [],
          weaknesses: Array.isArray(raw?.weaknesses)
            ? raw.weaknesses.map((w: any) => ({
                topic: scrubPageNumbers(String(w?.topic || '')),
                severity: (w?.severity === 'high' || w?.severity === 'low' ? w.severity : 'medium') as
                  | 'high'
                  | 'medium'
                  | 'low',
                diagnosis: scrubPageNumbers(String(w?.diagnosis || '')),
                recommendedAction: scrubPageNumbers(String(w?.recommendedAction || '')),
              }))
            : [],
          recurringMistakeInsights: Array.isArray(raw?.recurringMistakeInsights)
            ? raw.recurringMistakeInsights.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          priorityChaptersToStudy: Array.isArray(raw?.priorityChaptersToStudy)
            ? raw.priorityChaptersToStudy.map((x: any) => scrubPageNumbers(String(x)))
            : [],
          next7DaysGoal: scrubPageNumbers(String(raw?.next7DaysGoal || '')),
          motivationalMessage: scrubPageNumbers(String(raw?.motivationalMessage || '')),
          anonymizedMetricsSnapshot: anonymizedMetrics,
        },
        rawCitations: Array.isArray(raw?.citations) ? raw.citations : [],
        hasSufficientSources,
      };
    },
  });
}
