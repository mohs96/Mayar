import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createApp } from './server/app';

async function startServer() {
  const app = createApp();
  const PORT = Number(process.env.PORT || 3000);

  // Vite middleware strictly for local non-Vercel development
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (!process.env.VERCEL) {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  // Attach persistent WebSocket bridge only in non-serverless runtimes
  if (!process.env.VERCEL) {
    try {
      const { attachLiveTranslateWss } = await import('./server/live/liveTranslateBridge');
      attachLiveTranslateWss(httpServer);
    } catch (err: any) {
      console.warn('[LiveTranslate] WebSocket bridge could not be attached:', err?.message || err);
    }
  }

  const shutdown = () => {
    httpServer.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

void startServer();
