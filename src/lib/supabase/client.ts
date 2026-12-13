import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { isBrowserOnline, mapSupabaseError, SupabaseAppError } from './errors';

const ENV_SUPABASE_URL = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const ENV_SUPABASE_PUBLIC_KEY = String(
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env?.VITE_SUPABASE_ANON_KEY ||
    ''
).trim();

let runtimeUrl = ENV_SUPABASE_URL;
let runtimePublicKey = ENV_SUPABASE_PUBLIC_KEY;
let cachedClient: SupabaseClient | null = null;
let pendingConfigPromise: Promise<boolean> | null = null;

function createSafeStorage() {
  return {
    getItem(key: string): string | null {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return null;
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // Ignore storage quota / private mode restrictions
      }
    },
    removeItem(key: string): void {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Ignore
      }
    },
  };
}

export const supabaseConfigStatus = {
  get configured() {
    return Boolean(runtimeUrl && runtimePublicKey);
  },
  get hasUrl() {
    return Boolean(runtimeUrl);
  },
  get hasPublishableKey() {
    return Boolean(runtimePublicKey);
  },
};

export function isSupabaseConfigured(): boolean {
  return Boolean(runtimeUrl && runtimePublicKey);
}

/**
 * Hydrates ONLY public browser config (`url` + `publishableKey`) from `/api/supabase/public-config`
 * when `VITE_SUPABASE_*` variables are not set at build time.
 * NEVER handles any secret or service-role key on the frontend.
 */
export async function hydrateSupabasePublicConfig(): Promise<boolean> {
  if (isSupabaseConfigured()) return true;
  if (typeof window === 'undefined') return false;
  if (pendingConfigPromise) return pendingConfigPromise;

  pendingConfigPromise = (async () => {
    try {
      const res = await fetch('/api/supabase/public-config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return false;
      const data = await res.json().catch(() => null);
      if (data?.configured && typeof data.url === 'string' && typeof data.publishableKey === 'string') {
        runtimeUrl = data.url.trim();
        runtimePublicKey = data.publishableKey.trim();
        cachedClient = null;
        return Boolean(runtimeUrl && runtimePublicKey);
      }
      return false;
    } catch {
      return false;
    } finally {
      pendingConfigPromise = null;
    }
  })();

  return pendingConfigPromise;
}

/**
 * Returns the browser Supabase client initialized strictly with the public
 * publishable/anon key (protected by PostgreSQL Row Level Security).
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(runtimeUrl, runtimePublicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: createSafeStorage(),
      },
      global: {
        headers: {
          'x-client-info': 'mear-math-platform-web',
        },
      },
    });
  }
  return cachedClient;
}

export function requireSupabaseClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new SupabaseAppError({
      message: 'إعدادات Supabase العامة غير مفعلة بعد في البيئة.',
      code: 'SUPABASE_NOT_CONFIGURED',
      category: 'not_configured',
      retryable: false,
    });
  }
  return client;
}

export async function requireSupabaseClientAsync(): Promise<SupabaseClient> {
  if (!isSupabaseConfigured()) {
    await hydrateSupabasePublicConfig();
  }
  return requireSupabaseClient();
}

export async function checkSupabaseClientConnection(): Promise<{
  configured: boolean;
  online: boolean;
  reachable: boolean;
  error?: string;
}> {
  const online = isBrowserOnline();
  if (!isSupabaseConfigured() && online) {
    await hydrateSupabasePublicConfig();
  }
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      online,
      reachable: false,
      error: 'متغيرات SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY غير مضبوطة بعد.',
    };
  }
  if (!online) {
    return {
      configured: true,
      online: false,
      reachable: false,
      error: 'الجهاز غير متصل بالإنترنت حالياً.',
    };
  }

  try {
    const client = requireSupabaseClient();
    const { error } = await client.auth.getSession();
    if (error) {
      const mapped = mapSupabaseError(error);
      return { configured: true, online: true, reachable: false, error: mapped.message };
    }
    return { configured: true, online: true, reachable: true };
  } catch (err) {
    const mapped = mapSupabaseError(err);
    return { configured: true, online: true, reachable: false, error: mapped.message };
  }
}
