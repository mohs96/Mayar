import { Schema, ThinkingLevel, Type } from '@google/genai';
import { executeAssistantPipeline } from '../engineRunner';
import { AiEngineError } from '../geminiClient';
import { getDialectInstruction, IRAQI_6TH_MATH_CURRICULUM_GUARD } from '../prompts';
import type {
  AiActorContext,
  AiDialectMode,
  AiEngineResult,
  FormulaExtractorInput,
  FormulaExtractorOutput,
} from '../types';

const FORMULA_EXTRACTOR_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    scopeTitle: { type: Type.STRING },
    summary: { type: Type.STRING },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          itemType: { type: Type.STRING },
          chapterOrTopic: { type: Type.STRING },
          latex: { type: Type.STRING },
          arabicExplanation: { type: Type.STRING },
          usageConditions: { type: Type.STRING },
          commonMistakeWarning: { type: Type.STRING },
          miniExample: { type: Type.STRING },
          pageReference: { type: Type.INTEGER, nullable: true },
        },
        required: [
          'name',
          'itemType',
          'chapterOrTopic',
          'latex',
          'arabicExplanation',
          'usageConditions',
          'commonMistakeWarning',
        ],
      },
    },
    studyTip: { type: Type.STRING },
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
  required: ['scopeTitle', 'summary', 'items', 'studyTip', 'hasSufficientSources', 'citations'],
};

export async function runFormulaExtractorAssistant(
  input: FormulaExtractorInput,
  actor: AiActorContext
): Promise<AiEngineResult<FormulaExtractorOutput>> {
  const topicQuery = String(
    input?.topicQuery || input?.context?.lessonTitle || input?.context?.chapterTitle || ''
  ).trim();
  const sourceText = String(input?.sourceText || input?.context?.pageText || '').trim();

  if (
    !topicQuery &&
    !sourceText &&
    !input?.context?.chapterId &&
    !input?.context?.lessonId &&
    !input?.context?.textbookId &&
    !input?.context?.educationalFileId
  ) {
    throw new AiEngineError(
      'INVALID_INPUT',
      400,
      'يرجى تحديد الموضوع أو الفصل أو إرفاق النص لاستخراج القوانين والتعاريف منه.'
    );
  }

  const dialect: AiDialectMode = input.dialect || 'mixed_iraqi_formal';
  const includeDefinitions = input.includeDefinitions !== false;
  const includeTheorems = input.includeTheorems !== false;

  const systemInstruction = `${IRAQI_6TH_MATH_CURRICULUM_GUARD}

دورك الآن: محرك استخراج القوانين والتعاريف والمبرهنات لمنهج الرياضيات للصف السادس العلمي العراقي.
${getDialectInstruction(dialect)}

التعليمات:
- استخرج القوانين (${includeDefinitions ? 'والتعاريف الأساسية' : 'بدون تعاريف مطولة'}) (${includeTheorems ? 'والمبرهنات/النتائج' : ''}) المتعلقة بالطلب.
- itemType يجب أن يكون أحد القيم: "formula" أو "definition" أو "theorem" أو "rule".
- اكتب الصيغة الرياضية في latex بصيغة KaTeX صالحة ودقيقة 100%.
- وضح شروط الاستخدام (مثل مجال المتغيرات أو شرط القطع أو شروط رول) في usageConditions.
- نبه الطالب لأخطر خطأ يقع فيه الطلبة عند تطبيق القانون في commonMistakeWarning.
- التزم بمصادر [RAG_SOURCES] ولا تخترع أرقام صفحات غير موجودة فيه.`;

  const ctx = input.context || {};
  const ragQuery = [topicQuery, sourceText.slice(0, 300), ctx.chapterTitle || '', ctx.lessonTitle || '']
    .filter(Boolean)
    .join(' ');

  return executeAssistantPipeline<any, FormulaExtractorOutput>({
    assistantId: 'formula_extractor',
    actor,
    dialect,
    ragQuery,
    curriculumContext: ctx,
    systemInstruction,
    responseSchema: FORMULA_EXTRACTOR_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
    buildContents: ({ ragBlock, resolvedContext, sanitize }) => {
      const prompt = [
        topicQuery ? `الموضوع المطلوب: ${sanitize(topicQuery)}` : '',
        resolvedContext.chapterTitle ? `الفصل: ${resolvedContext.chapterTitle}` : '',
        ragBlock,
        sourceText ? `[النص المرسل لاستخراج القوانين منه]\n${sanitize(sourceText.slice(0, 12000))}` : '',
        'استخرج القوانين والتعاريف بدقة في مصفوفة منظمة قابلة للعرض كبطاقات مراجعة.',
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

      const allowedTypes = new Set(['formula', 'definition', 'theorem', 'rule']);
      const items = Array.isArray(raw?.items)
        ? raw.items.map((it: any) => ({
            name: scrubPageNumbers(String(it?.name || 'قاعدة رياضية')),
            itemType: (allowedTypes.has(it?.itemType) ? it.itemType : 'formula') as
              | 'formula'
              | 'definition'
              | 'theorem'
              | 'rule',
            chapterOrTopic: scrubPageNumbers(String(it?.chapterOrTopic || topicQuery || 'السادس العلمي')),
            latex: String(it?.latex || ''),
            arabicExplanation: scrubPageNumbers(String(it?.arabicExplanation || '')),
            usageConditions: scrubPageNumbers(String(it?.usageConditions || '')),
            commonMistakeWarning: scrubPageNumbers(String(it?.commonMistakeWarning || '')),
            miniExample: it?.miniExample ? scrubPageNumbers(String(it.miniExample)) : undefined,
            pageReference:
              typeof it?.pageReference === 'number' && validPages.has(it.pageReference)
                ? it.pageReference
                : null,
          }))
        : [];

      const hasSufficientSources =
        (sources.length > 0 || sourceText.length >= 30) && Boolean(raw?.hasSufficientSources ?? true);

      return {
        data: {
          scopeTitle: scrubPageNumbers(String(raw?.scopeTitle || topicQuery || 'القوانين والتعاريف')),
          summary: scrubPageNumbers(String(raw?.summary || '')),
          items,
          studyTip: scrubPageNumbers(String(raw?.studyTip || '')),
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
