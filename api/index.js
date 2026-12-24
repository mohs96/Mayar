let cachedApp = null;

async function loadApp() {
  if (cachedApp) return cachedApp;
  const bundle = await import('./_bundle.cjs');
  const resolved =
    bundle?.default?.default ||
    bundle?.default?.app ||
    bundle?.default ||
    bundle?.app ||
    bundle;

  if (typeof resolved !== 'function') {
    const err = new Error('Express app handler export missing from api/_bundle.cjs');
    err.code = 'BUNDLE_EXPORT_INVALID';
    throw err;
  }

  cachedApp = resolved;
  return cachedApp;
}

export default async function handler(req, res) {
  try {
    const app = await loadApp();
    return app(req, res);
  } catch (err) {
    const rawCode =
      typeof err?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(err.code)
        ? err.code
        : 'SERVER_INIT_FAILED';
    console.error(
      '[Vercel API Handler] Failed to initialize or handle request:',
      JSON.stringify({
        code: rawCode,
        errorName: err?.name || 'Error',
        message: String(err?.message || '').slice(0, 240),
      })
    );

    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          error: 'تعذر تهيئة خادم الواجهة البرمجية.',
          code: rawCode === 'ERR_REQUIRE_ESM' ? 'RUNTIME_REQUIRE_ESM' : rawCode,
        })
      );
    }
  }
}
