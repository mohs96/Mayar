import { Router, Response } from 'express';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  PlatformRole,
} from '../middleware/platformAuth';
import {
  AiActorContext,
  AiEngineError,
  FALLBACK_GEMINI_MODEL,
  getGeminiModelChain,
  getSystemQuotaConfig,
  isGeminiConfigured,
  PRIMARY_GEMINI_MODEL,
  readUserQuotaSnapshot,
  runExamGeneratorAssistant,
  runFormulaExtractorAssistant,
  runLectureSummarizerAssistant,
  runMathTutorAssistant,
  runMistakeDetectorAssistant,
  runRevisionPlanAssistant,
  runStudentLevelAnalyzerAssistant,
  SECONDARY_GEMINI_MODEL,
} from '../services/aiEngine';
import { resolveRequestLanguage } from '../services/aiEngine/prompts';

export const aiEngineRouter = Router();

aiEngineRouter.use(authenticatePlatformUser);

function toAiActorRole(role: PlatformRole): AiActorContext['role'] {
  if (role === 'admin' || role === 'super_admin') return 'admin';
  if (role === 'teacher' || role === 'editor' || role === 'supervisor') return 'teacher';
  return 'student';
}

function buildActor(req: PlatformAuthenticatedRequest): AiActorContext {
  const user = req.platformUser!;
  const piiValues: string[] = [];
  if (user.email) piiValues.push(user.email);
  if (user.displayName && user.displayName.length >= 3) piiValues.push(user.displayName);

  return {
    uid: user.uid,
    role: toAiActorRole(user.role),
    authProvider: user.authProvider,
    supabaseUserId: user.supabaseUserId,
    knownPiiValues: piiValues,
    language: resolveRequestLanguage(req),
  };
}

function handleAiError(res: Response, err: any) {
  if (err instanceof AiEngineError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.detail ? { detail: err.detail } : {}),
      ...(err.attemptedModels ? { attemptedModels: err.attemptedModels } : {}),
    });
  }
  console.error('[AI Engine Route Error]:', err);
  return res.status(500).json({
    error: 'حدث خطأ داخلي في محرك الذكاء الاصطناعي، يرجى المحاولة لاحقاً.',
    code: 'INTERNAL_ENGINE_ERROR',
  });
}

// 1. Engine Status & Capabilities (No secrets exposed)
aiEngineRouter.get('/status', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const actor = buildActor(req);
    const [cfg, quota] = await Promise.all([
      getSystemQuotaConfig(),
      readUserQuotaSnapshot(actor),
    ]);
    return res.json({
      configured: isGeminiConfigured(),
      enabled: cfg.enabled,
      primaryModel: PRIMARY_GEMINI_MODEL,
      secondaryModel: SECONDARY_GEMINI_MODEL,
      fallbackModel: FALLBACK_GEMINI_MODEL,
      modelChain: getGeminiModelChain(),
      assistants: [
        'math_tutor',
        'lecture_summarizer',
        'formula_extractor',
        'mistake_detector',
        'exam_generator',
        'student_level_analyzer',
        'revision_plan_assistant',
      ],
      quota,
    });
  } catch (err) {
    return handleAiError(res, err);
  }
});

// 2. Current User Quota Snapshot
aiEngineRouter.get('/quota', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const actor = buildActor(req);
    const quota = await readUserQuotaSnapshot(actor);
    return res.json({ quota });
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 1: مدرس الرياضيات الذكي
aiEngineRouter.post('/math-tutor', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runMathTutorAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 2: ملخص المحاضرات
aiEngineRouter.post('/lecture-summarizer', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runLectureSummarizerAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 3: استخراج القوانين والتعاريف
aiEngineRouter.post('/formula-extractor', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runFormulaExtractorAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 4: كاشف الأخطاء الرياضية
aiEngineRouter.post('/mistake-detector', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runMistakeDetectorAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 5: مولد الامتحانات
aiEngineRouter.post('/exam-generator', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runExamGeneratorAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 6: محلل مستوى الطالب
aiEngineRouter.post('/student-level-analyzer', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runStudentLevelAnalyzerAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});

// Assistant 7: مساعد إنشاء خطط المراجعة
aiEngineRouter.post('/revision-plan', async (req: PlatformAuthenticatedRequest, res) => {
  try {
    const result = await runRevisionPlanAssistant(req.body || {}, buildActor(req));
    return res.json(result);
  } catch (err) {
    return handleAiError(res, err);
  }
});
