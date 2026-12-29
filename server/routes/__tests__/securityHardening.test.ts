import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../../app';
import { verifySolutionWithCas } from '../../lib/casVerifier';
import {
  normalizeRole,
  requirePlatformRoles,
  type PlatformAuthenticatedRequest,
  type PlatformRole,
} from '../../middleware/platformAuth';

async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object', 'Server failed to bind');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('security hardening: /api/health & admin diagnostics', () => {
  it('public GET /api/health returns only minimal liveness payload with zero internal metadata', async () => {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal(body.status, 'healthy');
      assert.equal(typeof body.timestamp, 'string');
      assert.deepEqual(Object.keys(body).sort(), ['ok', 'status', 'timestamp']);
      assert.equal('firebase' in body, false);
      assert.equal('firebaseAdminReady' in body, false);
      assert.equal('hasSuperAdminConfig' in body, false);
      assert.equal('nodeVersion' in body, false);
      assert.equal('projectId' in body, false);
    });
  });

  it('GET /api/admin/health/diagnostics rejects unauthenticated callers with 401', async () => {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/admin/health/diagnostics`);
      assert.equal(res.status, 401);
    });
  });

  it('requirePlatformRoles rejects student, parent, teacher, supervisor, editor on admin routes', () => {
    const guard = requirePlatformRoles(['admin', 'super_admin']);
    const deniedRoles: PlatformRole[] = ['student', 'parent', 'teacher', 'supervisor', 'editor'];

    for (const role of deniedRoles) {
      let statusCode = 200;
      let nextCalled = false;
      const req = {
        platformUser: {
          uid: `u-${role}`,
          email: `${role}@example.com`,
          displayName: role,
          role,
          rawRole: role,
          authProvider: 'firebase',
          supabaseUserId: null,
        },
      } as PlatformAuthenticatedRequest;
      const res = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      } as any;

      guard(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false, `Expected role ${role} to be denied`);
      assert.equal(statusCode, 403, `Expected 403 for role ${role}`);
    }
  });

  it('requirePlatformRoles(["admin"]) authorizes super_admin without collapsing role identity', () => {
    const guard = requirePlatformRoles(['admin']);
    let nextCalled = false;
    const req = {
      platformUser: {
        uid: 'u-super',
        email: 'super@example.com',
        displayName: 'Super',
        role: 'super_admin',
        rawRole: 'super_admin',
        authProvider: 'firebase',
        supabaseUserId: null,
      },
    } as PlatformAuthenticatedRequest;
    const res = {
      status() {
        throw new Error('Should not respond with error');
      },
      json() {
        return this;
      },
    } as any;

    guard(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(req.platformUser?.role, 'super_admin');
  });
});

describe('security hardening: normalizeRole', () => {
  it('preserves all 7 canonical roles distinctly', () => {
    const roles: PlatformRole[] = [
      'student',
      'parent',
      'teacher',
      'supervisor',
      'editor',
      'admin',
      'super_admin',
    ];
    for (const role of roles) {
      assert.equal(normalizeRole(role), role);
      assert.equal(normalizeRole(`  ${role.toUpperCase()}  `), role);
    }
  });

  it('supports safe aliases and defaults empty/unknown values to student', () => {
    assert.equal(normalizeRole('superadmin'), 'super_admin');
    assert.equal(normalizeRole('super-admin'), 'super_admin');
    assert.equal(normalizeRole('guardian'), 'parent');
    assert.equal(normalizeRole(''), 'student');
    assert.equal(normalizeRole(null), 'student');
    assert.equal(normalizeRole(undefined), 'student');
    assert.equal(normalizeRole('root'), 'student');
    assert.equal(normalizeRole('owner'), 'student');
  });
});

describe('security hardening: casVerifier header forwarding', () => {
  it('forwards X-Miyar-Internal-Secret and optional Bearer auth header to /api/cas/verify', async () => {
    const prevFetch = globalThis.fetch;
    const prevCasUrl = process.env.CAS_VERIFY_URL;
    const prevSecret = process.env.CAS_INTERNAL_SECRET;

    let capturedHeaders: Record<string, string> = {};
    process.env.CAS_VERIFY_URL = 'https://cas.example.test/api/cas/verify';
    process.env.CAS_INTERNAL_SECRET = 'test-secret-value-at-least-16-chars';

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          engine: 'sympy',
          overallStatus: 'verified',
          casChecked: true,
          summary: { total: 1, passed: 1, failed: 0, skipped: 0 },
          diagnostics: [
            { check: 'step_equivalence', stepNo: 1, status: 'passed', ok: true, message: 'ok' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const result = await verifySolutionWithCas({
        domainProfile: 'stem_math',
        steps: [{ stepNo: 1, lhs: '(x+1)^2', rhs: 'x^2 + 2*x + 1' }],
        authHeader: 'Bearer caller-token-1234567890',
      });
      assert.equal(result.engine, 'sympy_remote');
      assert.equal(result.overallStatus, 'verified');
      assert.equal(capturedHeaders['X-Miyar-Internal-Secret'], 'test-secret-value-at-least-16-chars');
      assert.equal(capturedHeaders.Authorization, 'Bearer caller-token-1234567890');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevCasUrl === undefined) delete process.env.CAS_VERIFY_URL;
      else process.env.CAS_VERIFY_URL = prevCasUrl;
      if (prevSecret === undefined) delete process.env.CAS_INTERNAL_SECRET;
      else process.env.CAS_INTERNAL_SECRET = prevSecret;
    }
  });
});
