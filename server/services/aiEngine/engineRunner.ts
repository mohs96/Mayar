import { Schema, ThinkingLevel } from '@google/genai';
import {
  AiEngineError,
  generateStructuredWithGemini,
} from './geminiClient';
import {
  detectLeakedPiiInPayload,
  sanitizeTextForLlm,
} from './piiSanitizer';
import {
  logAiEngineError,
  logAiEngineUsage,
  refundQuotaSlot,
  reserveQuotaSlot,
} from './quotaAndTelemetry';
import {
  formatRagSourcesBlock,
  retrieveUnifiedCurriculumRag,
  stripHallucinatedPageNumbers,
  verifyAndFilterCitations,
} from './ragRetriever';
import { appendLanguageInstruction } from './prompts';
import type {
  AiActorContext,
  AiAssistantId,
  AiDialectMode,
  AiEngineResult,
  CurriculumContextInput,
  RagVerifiedSource,
} from './types';

export interface PipelineConfig<TModelRaw, TFinalData> {
  assistantId: AiAssistantId;
  actor: AiActorContext;
  dialect: AiDialectMode;
  ragQuery: string;
  curriculumContext?: CurriculumContextInput;
  includeExamOnlyForStaff?: boolean;
  systemInstruction: string;
  buildContents: (args: {
    ragBlock: string;
    sources: RagVerifiedSource[];
    resolvedContext: CurriculumContextInput;
    ministerialSamples: any[];
    sanitize: (text: string) => string;
  }) => any[];
  responseSchema: Schema;
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  maxOutputTokens?: number;
  mapAndGroundResult: (args: {
    raw: TModelRaw;
    sources: RagVerifiedSource[];
    resolvedContext: CurriculumContextInput;
    scrubPageNumbers: (text: string) => string;
  }) => {
    data: TFinalData;
    rawCitations?: Array<{ sourceId?: string; sourceTitle?: string; pageNumber?: number | null }>;
    hasSufficientSources: boolean;
    insufficientSourceNotice?: string;
  };
}

function collectStringsForPiiAudit(contents: any[]): string {
  const parts: string[] = [];
  for (const item of contents) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (item && typeof item === 'object') {
      if (typeof item.text === 'string') parts.push(item.text);
      if (Array.isArray(item.parts)) {
        parts.push(collectStringsForPiiAudit(item.parts));
      }
    }
  }
  return parts.join('\n');
}

export async function executeAssistantPipeline<TModelRaw, TFinalData>(
  cfg: PipelineConfig<TModelRaw, TFinalData>
): Promise<AiEngineResult<TFinalData>> {
  const startedAt = Date.now();
  const forbiddenPii = [cfg.actor.uid, ...(cfg.actor.knownPiiValues || [])];
  let totalRedacted = 0;

  const sanitize = (input: string): string => {
    const res = sanitizeTextForLlm(input, forbiddenPii);
    totalRedacted += res.redactedCount;
    return res.sanitized;
  };

  // 1. Reserve quota slot atomically BEFORE invoking RAG + Gemini
  const reservation = await reserveQuotaSlot(cfg.actor);

  try {
    // 2. Retrieve RAG sources across Firestore + Supabase + R2 files
    const ragCtx: CurriculumContextInput = {
      ...(cfg.curriculumContext || {}),
      allowUnpublishedForStaff:
        cfg.actor.role !== 'student' && Boolean(cfg.curriculumContext?.allowUnpublishedForStaff),
    };

    const rag = await retrieveUnifiedCurriculumRag(cfg.ragQuery, ragCtx, {
      includeExamOnlyForStaff: Boolean(cfg.includeExamOnlyForStaff && cfg.actor.role !== 'student'),
      maxSources: 10,
    });

    const ragBlock = formatRagSourcesBlock(rag.sources);

    // 3. Assemble PII-sanitized prompt contents
    const contents = cfg.buildContents({
      ragBlock,
      sources: rag.sources,
      resolvedContext: rag.resolvedContext,
      ministerialSamples: rag.ministerialSamples,
      sanitize,
    });

    // Final PII guard check before sending anything to Gemini
    const auditText = collectStringsForPiiAudit(contents);
    const leaked = detectLeakedPiiInPayload(auditText, cfg.actor.knownPiiValues || []);
    if (leaked.length > 0) {
      // Re-run sanitization across text parts if caller accidentally passed raw string
      for (const entry of contents) {
        if (entry && Array.isArray(entry.parts)) {
          for (const part of entry.parts) {
            if (part && typeof part.text === 'string') {
              part.text = sanitize(part.text);
            }
          }
        }
      }
    }

    // 4. Execute Gemini structured request
    const geminiRes = await generateStructuredWithGemini<TModelRaw>({
      systemInstruction: appendLanguageInstruction(cfg.systemInstruction, cfg.actor.language || 'ar'),
      contents,
      responseSchema: cfg.responseSchema,
      thinkingLevel: cfg.thinkingLevel ?? ThinkingLevel.LOW,
      timeoutMs: cfg.timeoutMs ?? 55000,
      maxOutputTokens: cfg.maxOutputTokens,
    });

    // 5. Verify citations & strip fabricated page numbers
    const allowedPage = rag.resolvedContext.printedPageNumber || rag.resolvedContext.pageNumber;
    const scrubPageNumbers = (txt: string) =>
      stripHallucinatedPageNumbers(txt, rag.sources, allowedPage);

    const mapped = cfg.mapAndGroundResult({
      raw: geminiRes.data,
      sources: rag.sources,
      resolvedContext: rag.resolvedContext,
      scrubPageNumbers,
    });

    const verifiedCitations = verifyAndFilterCitations(mapped.rawCitations, rag.sources);
    const hasSufficientSources =
      rag.sources.length > 0 ? Boolean(mapped.hasSufficientSources) : false;

    const insufficientSourceNotice = !hasSufficientSources
      ? mapped.insufficientSourceNotice ||
        'لم يتم العثور على صفحات أو مصادر مرفوعة مطابقة تماماً لهذا الموضوع في قاعدة المنهج الحالية؛ لذلك يعتمد الشرح على القواعد الرياضية المعتمدة لمنهج السادس العلمي العراقي دون نسبة أرقام صفحات غير مؤكدة.'
      : undefined;

    const durationMs = Date.now() - startedAt;

    // 6. Persist non-blocking telemetry
    logAiEngineUsage({
      actor: cfg.actor,
      assistantId: cfg.assistantId,
      modelUsed: geminiRes.modelUsed,
      ragSourcesCount: rag.sources.length,
      hasSufficientSources,
      piiRedactedCount: totalRedacted,
      durationMs,
      tokensUsed: geminiRes.tokensUsed,
    }).catch(() => {});

    return {
      assistantId: cfg.assistantId,
      dialect: cfg.dialect,
      modelUsed: geminiRes.modelUsed,
      data: mapped.data,
      citations: verifiedCitations,
      retrievedSourcesCount: rag.sources.length,
      hasSufficientSources,
      insufficientSourceNotice,
      quota: reservation.quota,
      tokensUsed: geminiRes.tokensUsed,
      durationMs,
    };
  } catch (err: any) {
    // Refund student daily quota ONLY on upstream 5xx / timeout errors, NOT on client 4xx errors
    const shouldRefund =
      err instanceof AiEngineError && (err.status >= 500 || err.code === 'GEMINI_TIMEOUT');
    if (shouldRefund) {
      await refundQuotaSlot(cfg.actor, reservation.quotaDocId, reservation.dateKey).catch(() => {});
    }

    logAiEngineError({
      actor: cfg.actor,
      assistantId: cfg.assistantId,
      errorCode: err instanceof AiEngineError ? err.code : 'UNKNOWN_ERROR',
      message: err?.message || 'AI engine error',
    }).catch(() => {});

    throw err;
  }
}
