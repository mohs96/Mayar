import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  AiClientError,
  callGroqChatCompletions,
  convertGeminiContentsToGroqMessages,
  DEFAULT_GROQ_FAST_MODEL,
  DEFAULT_GROQ_MODEL,
  normalizeGroqError,
  parseDefensiveJson,
  probeAiHealth,
  resolveAiProvider,
  resolveGroqConfig,
  sanitizeAiErrorMessage,
  stripReasoningAndFences,
} from '../../services/aiClient';

const ORIGINAL_ENV = {
  AI_PROVIDER: process.env.AI_PROVIDER,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_MODEL: process.env.GROQ_MODEL,
  GROQ_FAST_MODEL: process.env.GROQ_FAST_MODEL,
  GROQ_VISION_MODEL: process.env.GROQ_VISION_MODEL,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GOOGLE_API_KEY: process.env.GOOGLE_API_KEY,
};

function clearAiEnv() {
  delete process.env.AI_PROVIDER;
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_MODEL;
  delete process.env.GROQ_FAST_MODEL;
  delete process.env.GROQ_VISION_MODEL;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
}

function restoreEnv() {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

afterEach(() => {
  restoreEnv();
});

describe('aiClient provider resolution', () => {
  it('auto-selects Groq whenever GROQ_API_KEY is non-empty even if GEMINI_API_KEY is also set', () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = '  "mock-groq-key-123456"  ';
    process.env.GEMINI_API_KEY = 'mock-gemini-key-123456';
    assert.equal(resolveAiProvider(), 'groq');
  });

  it('respects explicit AI_PROVIDER=groq and AI_PROVIDER=gemini', () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    process.env.GEMINI_API_KEY = 'mock-gemini-key';

    process.env.AI_PROVIDER = 'gemini';
    assert.equal(resolveAiProvider(), 'gemini');

    process.env.AI_PROVIDER = 'groq';
    assert.equal(resolveAiProvider(), 'groq');
  });

  it('falls back to Gemini when GROQ_API_KEY is absent and GEMINI_API_KEY is set', () => {
    clearAiEnv();
    process.env.GEMINI_API_KEY = 'mock-gemini-only-key';
    assert.equal(resolveAiProvider(), 'gemini');
  });

  it('throws structured AI_KEY_MISSING (503) when no provider key is configured', () => {
    clearAiEnv();
    assert.throws(
      () => resolveAiProvider(),
      (err: any) =>
        err instanceof AiClientError &&
        err.code === 'AI_KEY_MISSING' &&
        err.status === 503
    );
  });
});

describe('aiClient verified Groq defaults & modality gating', () => {
  it('defaults to verified models openai/gpt-oss-120b and openai/gpt-oss-20b with empty vision model', () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    const cfg = resolveGroqConfig();
    assert.equal(cfg.model, DEFAULT_GROQ_MODEL);
    assert.equal(cfg.model, 'openai/gpt-oss-120b');
    assert.equal(cfg.fastModel, DEFAULT_GROQ_FAST_MODEL);
    assert.equal(cfg.fastModel, 'openai/gpt-oss-20b');
    assert.equal(cfg.visionModel, '');
  });

  it('rejects image inlineData with HTTP 422 AI_VISION_UNSUPPORTED when GROQ_VISION_MODEL is unset', async () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    await assert.rejects(
      () =>
        convertGeminiContentsToGroqMessages([
          {
            role: 'user',
            parts: [
              { text: 'اشرح الصورة' },
              { inlineData: { mimeType: 'image/jpeg', data: 'aGVsbG8=' } },
            ],
          },
        ]),
      (err: any) =>
        err instanceof AiClientError &&
        err.code === 'AI_VISION_UNSUPPORTED' &&
        err.status === 422 &&
        err.detail === 'GROQ_VISION_MODEL is not configured.'
    );
  });

  it('maps image inlineData to OpenAI image_url when GROQ_VISION_MODEL is configured', async () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    process.env.GROQ_VISION_MODEL = 'custom-vision-model';
    const converted = await convertGeminiContentsToGroqMessages([
      {
        role: 'user',
        parts: [
          { text: 'Describe this diagram' },
          { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } },
        ],
      },
    ]);
    assert.equal(converted.usesVision, true);
    const userContent = converted.messages[0].content;
    assert.ok(Array.isArray(userContent));
    assert.equal(userContent[1].type, 'image_url');
  });

  it('throws AI_PDF_TEXT_REQUIRED (422) when PDF extraction fails on invalid binary', async () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    await assert.rejects(
      () =>
        convertGeminiContentsToGroqMessages([
          {
            role: 'user',
            parts: [{ inlineData: { mimeType: 'application/pdf', data: 'bm90LWEtcGRm' } }],
          },
        ]),
      (err: any) =>
        err instanceof AiClientError &&
        err.code === 'AI_PDF_TEXT_REQUIRED' &&
        err.status === 422
    );
  });
});

describe('aiClient Groq error normalization & secret redaction', () => {
  it('maps 401 -> AI_KEY_INVALID, 403 -> AI_KEY_RESTRICTED, 429 -> AI_RATE_LIMITED, model_not_found -> AI_MODEL_UNAVAILABLE', () => {
    const e401 = normalizeGroqError({
      status: 401,
      errorBody: { error: { code: 'invalid_api_key', message: 'Invalid API key' } },
      model: 'openai/gpt-oss-120b',
    });
    assert.equal(e401.code, 'AI_KEY_INVALID');
    assert.equal(e401.status, 401);
    assert.equal(e401.provider, 'groq');

    const e403 = normalizeGroqError({
      status: 403,
      errorBody: { error: { message: 'Access denied' } },
      model: 'openai/gpt-oss-120b',
    });
    assert.equal(e403.code, 'AI_KEY_RESTRICTED');
    assert.equal(e403.status, 403);

    const e429 = normalizeGroqError({
      status: 429,
      errorBody: { error: { code: 'rate_limit_exceeded', message: 'Rate limit reached' } },
      retryAfter: '12',
      model: 'openai/gpt-oss-120b',
    });
    assert.equal(e429.code, 'AI_RATE_LIMITED');
    assert.equal(e429.status, 429);
    assert.equal(e429.retryAfter, '12');

    const eModel = normalizeGroqError({
      status: 404,
      errorBody: { error: { code: 'model_not_found', message: 'The model does not exist' } },
      model: 'missing-model',
    });
    assert.equal(eModel.code, 'AI_MODEL_UNAVAILABLE');
    assert.equal(eModel.status, 502);
  });

  it('redacts Groq/Gemini key patterns and Authorization headers', () => {
    process.env.GROQ_API_KEY = 'secret-groq-value-abc123';
    const raw = 'Authorization: Bearer secret-groq-value-abc123 failed with gsk_TestFakeToken987654321 and AIzaFakeTestKey1234567890';
    const safe = sanitizeAiErrorMessage(raw, 400);
    assert.equal(safe.includes('secret-groq-value'), false);
    assert.equal(safe.includes('gsk_'), false);
    assert.equal(safe.includes('AIza'), false);
    assert.equal(safe.includes('[REDACTED'), true);
  });
});

describe('aiClient reasoning sanitization & live health probe', () => {
  it('strips <think> tags and markdown fences before defensive JSON parsing', () => {
    const raw = `<think>\nlet me reason carefully about x + 1 = 2\n</think>\n\`\`\`json\n{"answer": "x = 1", "verified": true}\n\`\`\``;
    assert.equal(
      stripReasoningAndFences(raw),
      '{"answer": "x = 1", "verified": true}'
    );
    const parsed = parseDefensiveJson<{ answer: string; verified: boolean }>(raw, 'groq');
    assert.deepEqual(parsed, { answer: 'x = 1', verified: true });

    assert.throws(
      () => parseDefensiveJson('<think>only reasoning</think>not json at all', 'groq'),
      (err: any) => err instanceof AiClientError && err.code === 'AI_INVALID_JSON' && err.status === 502
    );
  });

  it('throws AI_EMPTY_RESPONSE (502) when Groq returns empty or null message content', async () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          model: 'openai/gpt-oss-120b',
          choices: [{ message: { content: null } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    await assert.rejects(
      () =>
        callGroqChatCompletions({
          messages: [{ role: 'user', content: 'Hello' }],
          fetchImpl: fakeFetch,
        }),
      (err: any) => err instanceof AiClientError && err.code === 'AI_EMPTY_RESPONSE' && err.status === 502
    );
  });

  it('probes Groq live with max_completion_tokens: 128 and "Reply with OK only." and returns ok/provider/model/latencyMs', async () => {
    clearAiEnv();
    process.env.GROQ_API_KEY = 'mock-groq-key';

    let capturedBody: any = null;
    let capturedAuth: string | null = null;
    const fakeFetch: typeof fetch = async (url, init) => {
      assert.equal(String(url), 'https://api.groq.com/openai/v1/chat/completions');
      capturedAuth = (init?.headers as Record<string, string>)?.Authorization || null;
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          model: 'openai/gpt-oss-120b',
          choices: [{ message: { content: '<think>ok</think>OK' } }],
          usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await probeAiHealth({ fetchImpl: fakeFetch });
    assert.equal(capturedAuth, 'Bearer mock-groq-key');
    assert.equal(capturedBody.model, 'openai/gpt-oss-120b');
    assert.equal(capturedBody.max_completion_tokens, 128);
    assert.equal(capturedBody.messages[0].content, 'Reply with OK only.');
    assert.equal(res.ok, true);
    assert.equal(res.provider, 'groq');
    assert.equal(res.model, 'openai/gpt-oss-120b');
    assert.equal(typeof res.latencyMs, 'number');
  });
});
