import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import express from 'express';
import {
  buildCandidateModelChain,
  classifyGeminiError,
  discoverAvailableModels,
  generateContentWithAutoDiscovery,
  getHttpStatusForGeminiErrorCode,
  probeGeminiHealth,
  resetGeminiClientCacheForTests,
  resolveGeminiApiKey,
  sanitizeGeminiErrorMessage,
} from '../../lib/geminiClient';
import {
  getGeminiModelChain,
  isRetiredGeminiModel,
  sanitizeUpstreamErrorMessage,
} from '../../lib/aiModels';

const ORIGINAL_ENV = {
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
  VITE_GEMINI_API_KEY: process.env.VITE_GEMINI_API_KEY,
  GEMINI_VISION_MODEL: process.env.GEMINI_VISION_MODEL,
  PRIMARY_GEMINI_MODEL: process.env.PRIMARY_GEMINI_MODEL,
  GEMINI_PRIMARY_MODEL: process.env.GEMINI_PRIMARY_MODEL,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
  VERCEL: process.env.VERCEL,
};

function restoreEnv() {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function clearGeminiEnv() {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.VITE_GEMINI_API_KEY;
  delete process.env.GEMINI_VISION_MODEL;
  delete process.env.PRIMARY_GEMINI_MODEL;
  delete process.env.GEMINI_PRIMARY_MODEL;
  delete process.env.GEMINI_MODEL;
}

afterEach(() => {
  restoreEnv();
  resetGeminiClientCacheForTests();
});

describe('resolveGeminiApiKey()', () => {
  it('returns empty key and null source when unset or whitespace', () => {
    clearGeminiEnv();
    assert.deepEqual(resolveGeminiApiKey(), { key: '', source: null });
    process.env.GEMINI_API_KEY = '   ';
    assert.deepEqual(resolveGeminiApiKey(), { key: '', source: null });
  });

  it('strips whitespace and accidental surrounding quotes', () => {
    clearGeminiEnv();
    process.env.GEMINI_API_KEY = '  "test-key-1234567890"  ';
    assert.deepEqual(resolveGeminiApiKey(), {
      key: 'test-key-1234567890',
      source: 'GEMINI_API_KEY',
    });
    process.env.GEMINI_API_KEY = " 'single-quoted-key-123' ";
    assert.deepEqual(resolveGeminiApiKey(), {
      key: 'single-quoted-key-123',
      source: 'GEMINI_API_KEY',
    });
  });

  it('strictly ignores VITE_* keys and falls back to GOOGLE_API_KEY', () => {
    clearGeminiEnv();
    process.env.VITE_GEMINI_API_KEY = 'should-never-be-used';
    assert.deepEqual(resolveGeminiApiKey(), { key: '', source: null });

    process.env.GOOGLE_API_KEY = '"google-fallback-key"';
    assert.deepEqual(resolveGeminiApiKey(), {
      key: 'google-fallback-key',
      source: 'GOOGLE_API_KEY',
    });

    process.env.GEMINI_API_KEY = 'primary-key';
    assert.deepEqual(resolveGeminiApiKey(), {
      key: 'primary-key',
      source: 'GEMINI_API_KEY',
    });
  });
});

describe('discoverAvailableModels()', () => {
  const sampleModels = [
    { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-preview-05-20', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/imagen-3.0-generate-002', supportedGenerationMethods: ['predict'] },
    { name: 'models/veo-2.0-generate-001', supportedGenerationMethods: ['predict'] },
    { name: 'models/gemini-1.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-no-gen', supportedGenerationMethods: ['countTokens'] },
  ];

  const expectedSorted = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro',
    'gemini-2.5-flash-preview-05-20',
  ];

  it('handles async-iterable Pager responses', async () => {
    const fakeAi: any = {
      models: {
        list: async () => ({
          async *[Symbol.asyncIterator]() {
            for (const item of sampleModels) yield item;
          },
        }),
      },
    };
    const found = await discoverAvailableModels(fakeAi, true);
    assert.deepEqual(found, expectedSorted);
  });

  it('handles .page object responses', async () => {
    const fakeAi: any = {
      models: {
        list: async () => ({ page: sampleModels }),
      },
    };
    const found = await discoverAvailableModels(fakeAi, true);
    assert.deepEqual(found, expectedSorted);
  });

  it('handles .models object responses', async () => {
    const fakeAi: any = {
      models: {
        list: async () => ({ models: sampleModels }),
      },
    };
    const found = await discoverAvailableModels(fakeAi, true);
    assert.deepEqual(found, expectedSorted);
  });

  it('handles direct array responses', async () => {
    const fakeAi: any = {
      models: {
        list: async () => sampleModels,
      },
    };
    const found = await discoverAvailableModels(fakeAi, true);
    assert.deepEqual(found, expectedSorted);
  });

  it('throws GEMINI_KEY_RESTRICTED on 403 referrer restriction during discovery', async () => {
    const fakeAi: any = {
      models: {
        list: async () => {
          const err: any = new Error('Requests from referer https://example.com are blocked');
          err.status = 403;
          err.code = 'PERMISSION_DENIED';
          throw err;
        },
      },
    };
    await assert.rejects(
      () => discoverAvailableModels(fakeAi, true),
      (err: any) => err?.code === 'GEMINI_KEY_RESTRICTED'
    );
  });

  it('keeps aiModels retired-model check aligned with geminiClient', () => {
    assert.equal(isRetiredGeminiModel('gemini-2.5-flash'), false);
    assert.equal(isRetiredGeminiModel('gemini-2.5-flash-lite'), false);
    assert.equal(isRetiredGeminiModel('gemini-1.5-flash'), true);
    assert.equal(isRetiredGeminiModel('gemini-2.0-flash'), true);
    assert.equal(getGeminiModelChain().length >= 2, true);
  });
});

describe('error classification and secret redaction', () => {
  it('classifies all key, quota, model, timeout, and upstream errors precisely', () => {
    assert.equal(
      classifyGeminiError({ status: 400, message: 'API_KEY_INVALID: API key not valid' }).code,
      'GEMINI_INVALID_API_KEY'
    );
    assert.equal(
      classifyGeminiError({ status: 403, message: 'PERMISSION_DENIED: SERVICE_DISABLED' }).code,
      'GEMINI_KEY_RESTRICTED'
    );
    assert.equal(
      classifyGeminiError({ status: 429, message: 'RESOURCE_EXHAUSTED quota exceeded' }).code,
      'GEMINI_RATE_LIMITED'
    );
    assert.equal(
      classifyGeminiError({ status: 404, message: 'models/foo is not found for api version' }).code,
      'GEMINI_MODEL_UNAVAILABLE'
    );
    assert.equal(
      classifyGeminiError({ status: 504, code: 'DEADLINE_EXCEEDED', message: 'Request timed out' }).code,
      'GEMINI_NETWORK_TIMEOUT'
    );
    assert.equal(
      classifyGeminiError({ status: 500, message: 'internal failure' }).code,
      'GEMINI_UPSTREAM_ERROR'
    );
    assert.equal(getHttpStatusForGeminiErrorCode('GEMINI_API_KEY_MISSING'), 503);
    assert.equal(getHttpStatusForGeminiErrorCode('GEMINI_RATE_LIMITED'), 429);
    assert.equal(getHttpStatusForGeminiErrorCode('GEMINI_NETWORK_TIMEOUT'), 504);
    assert.equal(getHttpStatusForGeminiErrorCode('GEMINI_INVALID_API_KEY'), 502);
    assert.equal(getHttpStatusForGeminiErrorCode('GEMINI_KEY_RESTRICTED'), 502);
  });

  it('redacts AIza keys, query keys, headers, Bearer tokens, and active env key', () => {
    const fakeKey = 'AIzaSyTestSecretKey9876543210ABCDE';
    process.env.GEMINI_API_KEY = fakeKey;
    const raw = `Error calling ?key=${fakeKey} x-goog-api-key: ${fakeKey} Authorization: Bearer supersecret.jwt.token`;
    const clean = sanitizeGeminiErrorMessage(raw, 400);
    assert.equal(clean.includes('AIzaSy'), false);
    assert.equal(clean.includes('supersecret'), false);
    assert.equal(clean.includes('[REDACTED'), true);
    assert.equal(sanitizeUpstreamErrorMessage(raw, 400).includes('AIzaSy'), false);
  });
});

describe('probeGeminiHealth() & generateContentWithAutoDiscovery()', () => {
  it('returns GEMINI_API_KEY_MISSING when no key is configured (never GEMINI_HEALTH_FAILED)', async () => {
    clearGeminiEnv();
    const res = await probeGeminiHealth();
    assert.equal(res.ok, false);
    assert.equal(res.keyConfigured, false);
    assert.equal(res.keySource, null);
    assert.equal(res.errorCode, 'GEMINI_API_KEY_MISSING');
    assert.notEqual(res.errorCode, 'GEMINI_HEALTH_FAILED');
    assert.ok(res.error && res.error.length > 0);
    assert.ok(res.checkedAt);
  });

  it('returns ok:true with activeModel when discovery and ping succeed', async () => {
    process.env.GEMINI_API_KEY = 'mock-active-key';
    const fakeAi: any = {
      models: {
        list: async () => [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }],
        generateContent: async (args: any) => {
          assert.equal(args.contents, 'ping');
          assert.equal(args.config.maxOutputTokens, 4);
          return { text: 'pong' };
        },
      },
    };
    const res = await probeGeminiHealth({ ai: fakeAi });
    assert.equal(res.ok, true);
    assert.equal(res.activeModel, 'gemini-2.5-flash');
    assert.equal(res.keyConfigured, true);
    assert.equal(res.keySource, 'GEMINI_API_KEY');
    assert.deepEqual(res.availableModels, ['gemini-2.5-flash']);
  });

  it('refreshes discovery once on 404 and succeeds with newly discovered model', async () => {
    let listCalls = 0;
    let genCalls = 0;
    const fakeAi: any = {
      models: {
        list: async () => {
          listCalls += 1;
          return [{ name: 'models/gemini-2.5-flash-live', supportedGenerationMethods: ['generateContent'] }];
        },
        generateContent: async (args: any) => {
          genCalls += 1;
          if (args.model === 'stale-model-override') {
            const err: any = new Error('models/stale-model-override is not found');
            err.status = 404;
            throw err;
          }
          return { text: '{"ok":true}' };
        },
      },
    };

    const result = await generateContentWithAutoDiscovery(
      () => ({ contents: 'hello', config: { thinkingBudget: 512, responseMimeType: 'application/json' } }),
      {
        ai: fakeAi,
        preferredModels: ['stale-model-override'],
      }
    );

    assert.equal(result.modelUsed, 'gemini-2.5-flash-live');
    assert.equal(listCalls, 1);
    assert.equal(genCalls, 2);
  });

  it('prefers env override, cached working model, then live discovered models before fallback', () => {
    clearGeminiEnv();
    process.env.GEMINI_VISION_MODEL = 'models/gemini-2.5-pro';
    const chain = buildCandidateModelChain(undefined, ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
    assert.equal(chain[0], 'gemini-2.5-pro');
    assert.equal(chain[1], 'gemini-2.5-flash');
    assert.equal(chain[2], 'gemini-2.5-flash-lite');
  });
});

describe('HTTP integration: health response and 2 MB JSON payload limit', () => {
  it('accepts a 2 MB base64 JSON payload without 413 under VERCEL=1 and returns structured health JSON', async () => {
    process.env.VERCEL = '1';
    clearGeminiEnv();

    const app = express();
    app.use(express.json({ limit: process.env.VERCEL ? '10mb' : '35mb' }));

    app.get('/api/admin/hybrid-ingestion/health', async (_req, res) => {
      const health = await probeGeminiHealth();
      return res.status(health.ok ? 200 : getHttpStatusForGeminiErrorCode(health.errorCode)).json(health);
    });

    app.post('/api/admin/hybrid-ingestion/batch', (req, res) => {
      const b64 = String(req.body?.pages?.[0]?.base64Data || '');
      return res.status(200).json({ ok: true, receivedBytes: b64.length });
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/admin/hybrid-ingestion/health`);
      assert.equal(healthRes.status, 503);
      const healthJson: any = await healthRes.json();
      assert.equal(healthJson.ok, false);
      assert.equal(healthJson.errorCode, 'GEMINI_API_KEY_MISSING');
      assert.notEqual(healthJson.errorCode, 'GEMINI_HEALTH_FAILED');
      assert.equal(healthJson.keyConfigured, false);

      // Send a ~2 MB base64 JSON payload
      const twoMbBase64 = 'A'.repeat(2 * 1024 * 1024);
      const batchRes = await fetch(`${baseUrl}/api/admin/hybrid-ingestion/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          textbookId: 'tb-1',
          chapterUnitId: 'auto',
          sourceFileName: 'sample.pdf',
          pages: [{ pageNumber: 1, mimeType: 'image/jpeg', base64Data: twoMbBase64 }],
        }),
      });
      assert.equal(batchRes.status, 200);
      const batchJson: any = await batchRes.json();
      assert.equal(batchJson.ok, true);
      assert.equal(batchJson.receivedBytes, twoMbBase64.length);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
