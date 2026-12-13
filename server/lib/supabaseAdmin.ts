import crypto from 'node:crypto';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import type { SupabaseAppRole, SupabaseMigrationMode } from '../../src/types/supabase';

const SUPABASE_URL = String(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
)
  .trim()
  .replace(/\/+$/, '');

const SUPABASE_PUBLIC_KEY = String(
  process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
).trim();

// Strictly Server-Only secret key (supports new `sb_secret_...` and legacy `service_role`)
const SUPABASE_ADMIN_KEY = String(
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
).trim();

const SUPABASE_JWKS_URL = String(
  process.env.SUPABASE_JWKS_URL ||
    (SUPABASE_URL ? `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` : '')
).trim();

let cachedAdminClient: SupabaseClient | null = null;
let cachedJwks: { keys: any[]; fetchedAt: number } | null = null;
const JWKS_CACHE_TTL_MS = 15 * 60 * 1000;

export function getMigrationMode(): SupabaseMigrationMode {
  const raw = String(process.env.SUPABASE_DB_MIGRATION_MODE || 'firebase_primary').trim();
  if (raw === 'dual_write' || raw === 'supabase_primary') return raw;
  return 'firebase_primary';
}

export function isSupabaseServerConfigured(): {
  hasUrl: boolean;
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  hasJwksUrl: boolean;
  readyForUserRls: boolean;
  readyForAdmin: boolean;
} {
  const hasUrl = Boolean(SUPABASE_URL);
  const hasPublicKey = Boolean(SUPABASE_PUBLIC_KEY);
  const hasSecretKey = Boolean(SUPABASE_ADMIN_KEY);
  const hasJwksUrl = Boolean(SUPABASE_JWKS_URL);
  return {
    hasUrl,
    hasPublicKey,
    hasSecretKey,
    hasJwksUrl,
    readyForUserRls: hasUrl && hasPublicKey,
    readyForAdmin: hasUrl && hasSecretKey,
  };
}

/**
 * Returns ONLY public, browser-safe Supabase settings (`url` + `publishableKey`).
 * NEVER includes `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`.
 */
export function getPublicSupabaseConfig(): {
  configured: boolean;
  url: string;
  publishableKey: string;
} {
  return {
    configured: Boolean(SUPABASE_URL && SUPABASE_PUBLIC_KEY),
    url: SUPABASE_URL,
    publishableKey: SUPABASE_PUBLIC_KEY,
  };
}

/**
 * Strictly Server-Only Admin Client using SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY.
 * Use ONLY for administrative tasks (role assignment, code activation,
 * staged data migration, audit writes) after verifying caller authorization.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ADMIN_KEY) {
    return null;
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(SUPABASE_URL, SUPABASE_ADMIN_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          'x-client-info': 'mear-math-platform-server-admin',
        },
      },
    });
  }
  return cachedAdminClient;
}

/**
 * Creates a per-request RLS-enforced Supabase client using the user's Bearer JWT
 * and the public publishable/anon key so PostgreSQL Row Level Security protects every query.
 */
export function getSupabaseUserClient(accessToken: string): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_PUBLIC_KEY || !accessToken) {
    return null;
  }
  return createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'x-client-info': 'mear-math-platform-server-rls',
      },
    },
  });
}

function base64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function fetchJwksKeys(): Promise<any[]> {
  if (!SUPABASE_JWKS_URL) return [];
  if (cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cachedJwks.keys;
  }
  const res = await fetch(SUPABASE_JWKS_URL, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return [];
  const data: any = await res.json().catch(() => null);
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  if (keys.length > 0) {
    cachedJwks = { keys, fetchedAt: Date.now() };
  }
  return keys;
}

/**
 * Verifies asymmetric Supabase JWTs (`ES256`, `RS256`, `EdDSA`) locally against
 * `SUPABASE_JWKS_URL` using Node crypto (zero external dependencies).
 */
async function verifyJwtLocallyWithJwks(token: string): Promise<{ sub: string; email?: string } | null> {
  if (!SUPABASE_JWKS_URL) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
    const alg = String(header?.alg || '');
    const kid = String(header?.kid || '');

    if (!['ES256', 'RS256', 'EdDSA'].includes(alg)) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    if (SUPABASE_URL) {
      const expectedIss = `${SUPABASE_URL}/auth/v1`;
      if (payload.iss && payload.iss !== expectedIss) {
        return null;
      }
    }
    if (!payload.sub || typeof payload.sub !== 'string') {
      return null;
    }

    const keys = await fetchJwksKeys();
    const matchedJwk = keys.find((k) => (!kid || k.kid === kid)) || null;
    if (!matchedJwk) return null;

    const publicKey = crypto.createPublicKey({ key: matchedJwk, format: 'jwk' });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = base64UrlToBuffer(parts[2]);

    const verified =
      alg === 'EdDSA'
        ? crypto.verify(null, signingInput, publicKey, signature)
        : crypto.verify(
            'sha256',
            signingInput,
            alg === 'ES256'
              ? { key: publicKey, dsaEncoding: 'ieee-p1363' }
              : publicKey,
            signature
          );

    if (!verified) return null;

    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
  } catch {
    return null;
  }
}

export async function verifySupabaseAccessToken(accessToken: string): Promise<{
  user: User;
  role: SupabaseAppRole;
} | null> {
  if (!accessToken) return null;

  let resolvedUser: User | null = null;
  const verifierClient = getSupabaseAdminClient() || getSupabaseUserClient(accessToken);

  if (verifierClient) {
    const { data, error } = await verifierClient.auth.getUser(accessToken);
    if (!error && data?.user) {
      resolvedUser = data.user;
    }
  }

  // Fallback to local JWKS cryptographic verification if auth.getUser is unavailable
  if (!resolvedUser) {
    const jwksClaims = await verifyJwtLocallyWithJwks(accessToken);
    if (!jwksClaims) return null;
    resolvedUser = {
      id: jwksClaims.sub,
      email: jwksClaims.email,
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '',
    } as User;
  }

  let role: SupabaseAppRole = 'student';
  const rlsOrAdminClient = getSupabaseAdminClient() || getSupabaseUserClient(accessToken);
  if (rlsOrAdminClient) {
    const { data: roleRow } = await rlsOrAdminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', resolvedUser.id)
      .maybeSingle();

    const rawRole = roleRow?.role;
    if (rawRole === 'admin' || rawRole === 'teacher' || rawRole === 'student') {
      role = rawRole;
    }
  }

  return { user: resolvedUser, role };
}

export async function checkSupabaseServerHealth(): Promise<{
  configured: boolean;
  adminConfigured: boolean;
  jwksConfigured: boolean;
  jwksReachable: boolean;
  reachable: boolean;
  schemaReady: boolean;
  latencyMs: number | null;
  migrationMode: SupabaseMigrationMode;
}> {
  const status = isSupabaseServerConfigured();
  const migrationMode = getMigrationMode();

  if (!status.hasUrl || (!status.hasPublicKey && !status.hasSecretKey)) {
    return {
      configured: false,
      adminConfigured: status.readyForAdmin,
      jwksConfigured: status.hasJwksUrl,
      jwksReachable: false,
      reachable: false,
      schemaReady: false,
      latencyMs: null,
      migrationMode,
    };
  }

  const start = Date.now();
  try {
    const key = SUPABASE_PUBLIC_KEY || SUPABASE_ADMIN_KEY;
    const adminClient = getSupabaseAdminClient();
    const [authHealthRes, jwksRes, schemaProbe] = await Promise.all([
      fetch(`${SUPABASE_URL}/auth/v1/health`, {
        headers: { apikey: key },
        signal: AbortSignal.timeout(5000),
      }),
      SUPABASE_JWKS_URL
        ? fetch(SUPABASE_JWKS_URL, { signal: AbortSignal.timeout(5000) }).catch(() => null)
        : Promise.resolve(null),
      adminClient
        ? Promise.resolve(
            adminClient.from('profiles').select('id', { count: 'exact', head: true })
          ).catch(() => ({ error: { message: 'probe_failed' } }))
        : Promise.resolve({ error: { message: 'no_admin_client' } }),
    ]);

    return {
      configured: true,
      adminConfigured: status.readyForAdmin,
      jwksConfigured: status.hasJwksUrl,
      jwksReachable: Boolean(jwksRes && jwksRes.ok),
      reachable: authHealthRes.ok,
      schemaReady: Boolean(adminClient && !schemaProbe?.error),
      latencyMs: Date.now() - start,
      migrationMode,
    };
  } catch {
    return {
      configured: true,
      adminConfigured: status.readyForAdmin,
      jwksConfigured: status.hasJwksUrl,
      jwksReachable: false,
      reachable: false,
      schemaReady: false,
      latencyMs: Date.now() - start,
      migrationMode,
    };
  }
}
