import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { aiTutorRouter } from "./server/routes/aiTutor";
import { aiLearningRouter } from "./server/routes/aiLearning";
import { aiEngineRouter } from "./server/routes/aiEngine";
import { gradingRouter } from "./server/routes/grading";
import { authRouter } from "./server/routes/auth";
import { parentRouter } from "./server/routes/parent";
import { supervisorRouter } from "./server/routes/supervisor";
import { questionBankRouter } from "./server/routes/questionBank";
import { curriculumFoundationRouter } from "./server/routes/curriculumFoundation";
import { driveRouter } from "./server/routes/drive";
import { drivePdfRouter } from "./server/routes/drivePdfExtraction";
import { studentsRouter } from "./server/routes/students";
import { uploadsRouter } from "./server/routes/uploads";
import { educationalFilesRouter } from "./server/routes/educationalFiles";
import { supabaseRouter } from "./server/routes/supabase";
import {
  attachLiveTranslateWss,
  LIVE_TRANSLATE_MODEL,
  liveAi,
  PRESET_VOICE_OPTIONS,
  SUPPORTED_TRANSLATION_LANGUAGES,
} from "./server/live/liveTranslateBridge";

import { authenticateFirebaseUser, requireRoles } from "./server/middleware/auth";
import { authenticatePlatformUser } from "./server/middleware/platformAuth";
import { extractGoogleAccessToken } from "./server/lib/driveClient";
import {
  aiEndpointLimiter,
  generalApiLimiter,
  sanitizeIncomingPayloads,
  securityHeadersMiddleware,
} from "./server/middleware/security";

const SAFE_SPREADSHEET_ID_RE = /^[a-zA-Z0-9-_]{10,128}$/;
const SAFE_SHEET_RANGE_RE = /^[A-Za-z0-9_!:'\u0600-\u06FF\s-]{1,80}$/;

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  // Serve PDF.js worker and CMap assets on same origin to eliminate cross-origin Worker "Script error."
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
  // Large 1 GB binary chunked upload routers mounted before JSON parser & global rate limiter
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/educational-files", educationalFilesRouter);

  app.use(express.json({ limit: '35mb' }));
  app.use('/api', sanitizeIncomingPayloads);
  app.use('/api', generalApiLimiter);

  app.use("/api/auth", authRouter);
  app.use("/api/students", studentsRouter);
  app.use("/api/ai/tutor", aiEndpointLimiter, aiTutorRouter);
  app.use("/api/ai-tutor", aiEndpointLimiter, aiTutorRouter);
  app.use("/api/ai/learning", aiEndpointLimiter, aiLearningRouter);
  app.use("/api/ai/engine", aiEndpointLimiter, aiEngineRouter);
  app.use("/api/grading", gradingRouter);
  app.use("/api/parent", parentRouter);
  app.use("/api/supervisor", supervisorRouter);
  app.use("/api/question-bank", questionBankRouter);
  app.use("/api/curriculum-foundation", curriculumFoundationRouter);
  app.use("/api/drive", driveRouter);
  app.use("/api/drive-pdf", aiEndpointLimiter, drivePdfRouter);
  app.use("/api/supabase", supabaseRouter);

  // API Routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', message: 'API is running' });
  });

  app.get('/api/live-translate/options', authenticatePlatformUser, (_req, res) => {
    res.json({
      configured: Boolean(liveAi),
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
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      const isJsonSyntaxError = err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400);
      if (isJsonSyntaxError) {
        return res.status(400).json({ error: 'صيغة بيانات JSON المرسلة غير صالحة.' });
      }
      return res.status(status).json({
        error: status >= 500 ? 'حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً.' : (err?.message || 'طلب غير صالح'),
      });
    }
    next(err);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
  attachLiveTranslateWss(httpServer);
}

startServer();
