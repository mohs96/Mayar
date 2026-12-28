export * from './types';
export {
  AiEngineError,
  isGeminiConfigured,
  PRIMARY_GEMINI_MODEL,
  SECONDARY_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  getGeminiModelChain,
} from './geminiClient';
export {
  sanitizeTextForLlm,
  buildAnonymizedStudentMetrics,
  detectLeakedPiiInPayload,
} from './piiSanitizer';
export {
  readUserQuotaSnapshot,
  getSystemQuotaConfig,
  reserveQuotaSlot,
  refundQuotaSlot,
  __resetInMemoryQuotaForTesting,
} from './quotaAndTelemetry';
export {
  retrieveUnifiedCurriculumRag,
  verifyAndFilterCitations,
  stripHallucinatedPageNumbers,
} from './ragRetriever';
export { loadAnonymizedStudentMetrics } from './studentPerformanceLoader';

// 7 Independent Assistant Entrypoints
export { runMathTutorAssistant } from './assistants/mathTutor';
export { runLectureSummarizerAssistant } from './assistants/lectureSummarizer';
export { runFormulaExtractorAssistant } from './assistants/formulaExtractor';
export { runMistakeDetectorAssistant } from './assistants/mistakeDetector';
export { runExamGeneratorAssistant } from './assistants/examGenerator';
export { runStudentLevelAnalyzerAssistant } from './assistants/studentLevelAnalyzer';
export { runRevisionPlanAssistant } from './assistants/revisionPlanAssistant';
