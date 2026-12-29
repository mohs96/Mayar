import express from 'express';
import path from 'path';
import { aiTutorRouter } from './routes/aiTutor';
import { aiLearningRouter } from './routes/aiLearning';
import { aiEngineRouter } from './routes/aiEngine';
import { gradingRouter } from './routes/grading';
import { authRouter } from './routes/auth';
import { parentRouter } from './routes/parent';
import { supervisorRouter } from './routes/supervisor';
import { questionBankRouter } from './routes/questionBank';
import { curriculumFoundationRouter } from './routes/curriculumFoundation';
import { driveRouter } from './routes/drive';
import { drivePdfRouter } from './routes/drivePdfExtraction';
import { studentsRouter } from './routes/students';
import { uploadsRouter } from './routes/uploads';
import { educationalFilesRouter } from './routes/educationalFiles';
import { curriculumStructurerRouter } from './routes/curriculumStructurer';
import { studentCurriculumRouter } from './routes/studentCurriculum';
import { curriculumRouter } from './routes/curriculum';
import { supabaseRouter } from './routes/supabase';
import { cortexRouter } from './routes/cortex';
import { cortexIngestionRouter } from './routes/cortexIngestion';
import { cortexReasonRouter, miyarStudioRouter } from './routes/miyarStudio';
import { subscriptionsRouter } from './routes/subscriptions';
import { hybridIngestionRouter } from './routes/hybridIngestion';
import { aiEvolutionRouter } from './routes/aiEvolution';
import { studyOsRouter } from './routes/studyOs';
import { activeThinkingRouter } from './routes/activeThinking';
import { rescueAndExamRouter } from './routes/rescueAndExam';
import { focusAndAudioRouter } from './routes/focusAndAudio';
import { decisionsRouter } from './routes/decisions';
import { recordPlatformIncident } from './lib/errorTelemetry';
import {
  getLiveTranslateWsUrl,
  isLiveTranslateConfigured,
  isLiveTranslateWsSupported,
  LIVE_TRANSLATE_MODEL,
  PRESET_VOICE_OPTIONS,
  SUPPORTED_TRANSLATION_LANGUAGES,
} from './live/liveTranslateConstants';
import { authenticateFirebaseUser, requireRoles } from './middleware/auth';
import { authenticatePlatformUser } from './middleware/platformAuth';
import { adminAuth, adminDb, getAdminDiagnostics } from './lib/firebaseAdmin';
import { extractGoogleAccessToken } from './lib/driveClient';
import {
  aiEndpointLimiter,
  generalApiLimiter,
  sanitizeIncomingPayloads,
  securityHeadersMiddleware,
} from './middleware/security';

const SAFE_SPREADSHEET_ID_RE = /^[a-zA-Z0-9-_]{10,128}$/;
const SAFE_SHEET_RANGE_RE = /^[A-Za-z0-9_!:'\u0600-\u06FF\s-]{1,80}$/;

/**
 * Pure Express app factory for both Vercel Serverless Functions (`api/index.js`)
 * and local/Cloud Run entry point (`server.ts`).
 * Contains NO top-level `vite` import, NO top-level `ws` import, and NO `app.listen()`.
 */
export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);

  // In non-Vercel local/container runtimes, also serve PDF.js assets from node_modules as a fallback
  // if `public/pdfjs/` has not been copied yet. On Vercel, static `dist/pdfjs/*` is served directly by CDN.
  if (!process.env.VERCEL) {
    app.use(
      '/pdfjs/build',
      express.static(path.join(process.cwd(), 'node_modules/pdfjs-dist/build'), {
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
        },
      })
    );
    app.use(
      '/pdfjs/cmaps',
      express.static(path.join(process.cwd(), 'node_modules/pdfjs-dist/cmaps'), {
        maxAge: '7d',
      })
    );
  }

  // Raw binary / upload routes mounted before global JSON parser so multipart/octet-stream stays untouched
  app.use('/api/uploads', uploadsRouter);
  app.use('/api/educational-files', educationalFilesRouter);

  // Global JSON body parser & sanitization BEFORE all JSON-consuming routers (including curriculum-structurer and hybrid-ingestion)
  app.use(express.json({ limit: process.env.VERCEL ? '10mb' : '35mb' }));
  app.use('/api', (req, res, next) => {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('multipart/form-data') || ct.includes('application/octet-stream')) {
      return next();
    }
    return sanitizeIncomingPayloads(req, res, next);
  });
  app.use('/api', generalApiLimiter);

  app.use('/api/curriculum-structurer', aiEndpointLimiter, curriculumStructurerRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api/ai/tutor', aiEndpointLimiter, aiTutorRouter);
  app.use('/api/ai-tutor', aiEndpointLimiter, aiTutorRouter);
  app.use('/api/ai/learning', aiEndpointLimiter, aiLearningRouter);
  app.use('/api/ai/engine', aiEndpointLimiter, aiEngineRouter);
  app.use('/api/grading', gradingRouter);
  app.use('/api/parent', parentRouter);
  app.use('/api/supervisor', supervisorRouter);
  app.use('/api/question-bank', questionBankRouter);
  app.use('/api/curriculum-foundation', curriculumFoundationRouter);
  app.use('/api/drive', driveRouter);
  app.use('/api/drive-pdf', aiEndpointLimiter, drivePdfRouter);
  app.use('/api/supabase', supabaseRouter);
  app.use('/api/curriculum', curriculumRouter);
  app.use('/api/student-curriculum', studentCurriculumRouter);
  app.use('/api/subscriptions', subscriptionsRouter);
  app.use('/api/decisions', aiEndpointLimiter, decisionsRouter);

  // Apply AI rate limiter strictly to actual AI generation endpoints (NOT /ingest/* or /audit/* or metadata routes)
  app.post('/api/cortex/reason', aiEndpointLimiter);
  app.post('/api/cortex/analyze', aiEndpointLimiter);
  app.post('/api/cortex/proposals/generate', aiEndpointLimiter);
  app.post('/api/studio/generate', aiEndpointLimiter);
  app.post('/api/admin/hybrid-ingestion/batch', aiEndpointLimiter);
  app.post('/api/admin/hybrid-ingestion/chapter-summary', aiEndpointLimiter);
  app.get('/api/admin/hybrid-ingestion/health', aiEndpointLimiter);
  app.post('/api/admin/ai-evolution/analyze-and-heal', aiEndpointLimiter);

  app.get('/api/student/study-os/diagnostic', aiEndpointLimiter);
  app.use('/api/student/study-os', studyOsRouter);
  app.post('/api/student/active-thinking/start-cue', aiEndpointLimiter);
  app.post('/api/student/active-thinking/twin-question', aiEndpointLimiter);
  app.post('/api/student/active-thinking/grade-paper', aiEndpointLimiter);
  app.post('/api/student/active-thinking/mistakes/retest-pack', aiEndpointLimiter);
  app.use('/api/student/active-thinking', activeThinkingRouter);
  app.post('/api/student/rescue-exam/exam/generate', aiEndpointLimiter);
  app.post('/api/student/rescue-exam/exam/grade-branch', aiEndpointLimiter);
  app.use('/api/student/rescue-exam', rescueAndExamRouter);
  app.post('/api/student/focus-audio/micro-script', aiEndpointLimiter);
  app.use('/api/student/focus-audio', focusAndAudioRouter);
  app.use('/api/admin/ai-evolution', aiEvolutionRouter);
  app.use('/api/admin/hybrid-ingestion', hybridIngestionRouter);
  app.use('/api/studio', miyarStudioRouter);
  app.use('/api/cortex', cortexReasonRouter);
  app.use('/api/cortex', cortexIngestionRouter);
  app.use('/api/cortex', cortexRouter);

  // API Routes
  app.get('/api/health', (_req, res) => {
    const adminDiag = getAdminDiagnostics();
    res.json({
      status: 'ok',
      message: 'API is running',
      firebaseAdminReady: Boolean(adminAuth && adminDb && adminDiag.credentialSource !== 'none'),
      hasSuperAdminConfig: Boolean(String(process.env.SUPER_ADMIN_EMAILS || '').trim()),
      nodeVersion: process.version,
      firebase: {
        credentialSource: adminDiag.credentialSource,
        hasServiceAccountJsonEnv: adminDiag.hasServiceAccountJsonEnv,
        serviceAccountJsonParsed: adminDiag.serviceAccountJsonParsed,
        hasSplitEnv: adminDiag.hasSplitClientEmailEnv && adminDiag.hasSplitPrivateKeyEnv,
        splitEnvParsed: adminDiag.splitEnvParsed,
        projectId: adminDiag.projectId,
        projectIdMatchesConfig: adminDiag.projectIdMatchesConfig,
        databaseId: adminDiag.databaseId,
        authReady: adminDiag.authInitialized,
        dbReady: adminDiag.dbInitialized,
        preferRest: adminDiag.preferRest,
        ...(adminDiag.initErrorCode ? { initErrorCode: adminDiag.initErrorCode } : {}),
      },
    });
  });

  app.get('/api/live-translate/options', authenticatePlatformUser, (_req, res) => {
    const externalWsUrl = getLiveTranslateWsUrl();
    res.json({
      configured: isLiveTranslateConfigured(),
      wsSupported: isLiveTranslateWsSupported(),
      ...(externalWsUrl ? { wsUrl: externalWsUrl } : {}),
      model: LIVE_TRANSLATE_MODEL,
      languages: SUPPORTED_TRANSLATION_LANGUAGES,
      voices: PRESET_VOICE_OPTIONS,
    });
  });

  app.post(
    '/api/sheets/import',
    authenticateFirebaseUser,
    requireRoles(['admin', 'super_admin']),
    async (req, res) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        return res.status(401).json({
          error: 'يرجى ربط حساب Google وتفويض صلاحية Google Sheets أولاً.',
        });
      }

      const rawId = String(req.body?.spreadsheetId || '').trim();
      const rawRange = String(req.body?.range || 'A1:Z10000').trim();

      if (!SAFE_SPREADSHEET_ID_RE.test(rawId)) {
        return res.status(400).json({ error: 'معرف جدول Google Sheets (spreadsheetId) غير صالح.' });
      }
      if (!SAFE_SHEET_RANGE_RE.test(rawRange)) {
        return res.status(400).json({ error: 'نطاق الخلايا المحدد غير صالح.' });
      }

      try {
        const response = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(rawId)}/values/${encodeURIComponent(rawRange)}`,
          {
            headers: { Authorization: `Bearer ${googleToken}` },
            signal: AbortSignal.timeout(20000),
          }
        );

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          return res.status(response.status).json({
            error: 'استجابة غير متوقعة من خدمة Google Sheets.',
          });
        }

        const data = await response.json();
        if (!response.ok) {
          const errorMsg = data.error?.message || 'تعذر قراءة جدول Google Sheets.';
          return res.status(response.status).json({
            error: errorMsg,
            code: data.error?.code || response.status,
            status: data.error?.status || 'UNKNOWN',
          });
        }

        return res.json(data);
      } catch (err: any) {
        console.error('[Sheets Import Error]:', err);
        return res.status(502).json({ error: 'تعذر الاتصال بخدمة Google Sheets حالياً.' });
      }
    }
  );

  // Prevent any unhandled /api route from falling through to Vite or SPA HTML fallback
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
  });

  // API error handler (never exposes raw stack/internal errors on 5xx)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.originalUrl.startsWith('/api') || req.path.startsWith('/api')) {
      console.error('[API Error]:', err);
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : 500;
      if (status >= 500) {
        recordPlatformIncident({
          code: err?.code || 'INTERNAL_SERVER_ERROR',
          route: `${req.method} ${req.originalUrl.split('?')[0]}`,
          status,
          message: err?.message || 'Internal server error',
        });
      }
      if (err?.type === 'entity.too.large' || status === 413) {
        return res.status(413).json({
          ok: false,
          error: 'حجم الطلب يتجاوز الحد المسموح به (10 MB). جرّب تقليل عدد الصفحات في الدفعة إلى صفحة واحدة.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }
      const isJsonSyntaxError =
        err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400);
      if (isJsonSyntaxError) {
        return res.status(400).json({
          ok: false,
          error: 'صيغة بيانات JSON المرسلة غير صالحة.',
          code: 'JSON_SYNTAX_ERROR',
        });
      }
      return res.status(status).json({
        ok: false,
        error:
          status >= 500
            ? 'حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً.'
            : err?.message || 'طلب غير صالح',
        code: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST',
      });
    }
    next(err);
  });

  return app;
}

export const app = createApp();
export default app;
