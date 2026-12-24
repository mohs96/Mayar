import { initializeApp, getApps, applicationDefault, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fallbackConfig from '../../firebase-applet-config.json';

export type FirebaseCredentialSource = 'service_account_json' | 'split_env' | 'adc' | 'none';

export interface FirebaseAdminDiagnostics {
  credentialSource: FirebaseCredentialSource;
  hasServiceAccountJsonEnv: boolean;
  serviceAccountJsonParsed: boolean;
  hasSplitClientEmailEnv: boolean;
  hasSplitPrivateKeyEnv: boolean;
  splitEnvParsed: boolean;
  hasGoogleApplicationCredentialsEnv: boolean;
  projectId: string | null;
  projectIdMatchesConfig: boolean;
  databaseId: string;
  authInitialized: boolean;
  dbInitialized: boolean;
  preferRest: boolean;
  initErrorCode: string | null;
}

let db: FirebaseFirestore.Firestore | null = null;
let auth: ReturnType<typeof getAuth> | null = null;
let isInitialized = false;
let initError = '';
let initErrorCode: string | null = null;
let credentialSource: FirebaseCredentialSource = 'none';
let resolvedProjectId: string | null = null;
let resolvedDatabaseId = '(default)';
let serviceAccountJsonParsed = false;
let splitEnvParsed = false;
let preferRestEnabled = false;

export function stripOuterQuotes(value: string): string {
  let result = String(value || '').trim();
  while (
    result.length >= 2 &&
    ((result.startsWith('"') && result.endsWith('"')) ||
      (result.startsWith("'") && result.endsWith("'")))
  ) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

export function normalizePrivateKey(rawKey: unknown): string {
  if (typeof rawKey !== 'string') return '';
  return stripOuterQuotes(rawKey)
    .replace(/\\+r\\+n/g, '\n')
    .replace(/\\+n/g, '\n')
    .replace(/\\+r/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

function escapeLiteralNewlinesInJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString && ch === '\n') {
      out += '\\n';
      continue;
    }
    if (inString && ch === '\r') {
      out += '\\r';
      continue;
    }
    out += ch;
  }
  return out;
}

function toServiceAccount(parsed: unknown): ServiceAccount | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, any>;
  const privateKey = normalizePrivateKey(obj.private_key ?? obj.privateKey);
  const clientEmail = String(obj.client_email || obj.clientEmail || '').trim();
  const projectId = String(obj.project_id || obj.projectId || '').trim();
  if (!privateKey || !clientEmail) return null;
  return {
    projectId: projectId || undefined,
    clientEmail,
    privateKey,
  };
}

function tryParseJsonCandidate(candidate: string): ServiceAccount | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const variants = [trimmed, escapeLiteralNewlinesInJsonStrings(trimmed)];
  for (const variant of variants) {
    try {
      const parsed = JSON.parse(variant);
      if (typeof parsed === 'string') {
        const inner = tryParseJsonCandidate(parsed);
        if (inner) return inner;
        continue;
      }
      const acct = toServiceAccount(parsed);
      if (acct) return acct;
    } catch {
      // Try next variant
    }
  }
  return null;
}

export function parseServiceAccountJsonString(rawEnv: unknown): ServiceAccount | null {
  const trimmed = String(rawEnv || '').trim();
  if (!trimmed) return null;

  // 1. Raw JSON or double-stringified JSON as-is (preserves valid outer JSON quotes)
  const asIs = tryParseJsonCandidate(trimmed);
  if (asIs) return asIs;

  const raw = stripOuterQuotes(trimmed);
  if (!raw) return null;

  // 2. Raw JSON after stripping accidental outer dashboard quotes (including literal newlines inside private_key)
  const direct = tryParseJsonCandidate(raw);
  if (direct) return direct;

  // 3. Base64-encoded JSON (ignore accidental whitespace/line-wraps from dashboards)
  const compactBase64 = raw.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=_-]+$/.test(compactBase64) && compactBase64.length >= 16) {
    try {
      const decoded = stripOuterQuotes(Buffer.from(compactBase64, 'base64').toString('utf8'));
      const fromBase64 = tryParseJsonCandidate(decoded);
      if (fromBase64) return fromBase64;
    } catch {
      return null;
    }
  }

  return null;
}

function parseServiceAccountFromJsonEnv(): ServiceAccount | null {
  return parseServiceAccountJsonString(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
}

function parseServiceAccountFromSplitEnv(): ServiceAccount | null {
  const clientEmail = stripOuterQuotes(String(process.env.FIREBASE_CLIENT_EMAIL || ''));
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  if (!clientEmail || !privateKey) return null;

  const projectId = stripOuterQuotes(
    String(
      process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId || ''
    )
  );

  return {
    projectId: projectId || undefined,
    clientEmail,
    privateKey,
  };
}

const hasServiceAccountJsonEnv = Boolean(String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim());
const hasSplitClientEmailEnv = Boolean(String(process.env.FIREBASE_CLIENT_EMAIL || '').trim());
const hasSplitPrivateKeyEnv = Boolean(String(process.env.FIREBASE_PRIVATE_KEY || '').trim());
const hasGoogleApplicationCredentialsEnv = Boolean(
  String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()
);
const isVercelRuntime = Boolean(String(process.env.VERCEL || '').trim());
const configProjectId = String(fallbackConfig.projectId || '').trim();

try {
  const projectId = stripOuterQuotes(
    String(
      process.env.FIREBASE_PROJECT_ID ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        configProjectId ||
        ''
    )
  );

  const jsonServiceAccount = parseServiceAccountFromJsonEnv();
  serviceAccountJsonParsed = Boolean(jsonServiceAccount);
  const splitServiceAccount = jsonServiceAccount ? null : parseServiceAccountFromSplitEnv();
  splitEnvParsed = Boolean(splitServiceAccount);

  let firebaseApp: App;

  if (getApps().length === 0) {
    if (jsonServiceAccount) {
      resolvedProjectId = jsonServiceAccount.projectId || projectId || null;
      firebaseApp = initializeApp({
        credential: cert(jsonServiceAccount),
        projectId: resolvedProjectId || undefined,
      });
      credentialSource = 'service_account_json';
    } else if (splitServiceAccount) {
      resolvedProjectId = splitServiceAccount.projectId || projectId || null;
      firebaseApp = initializeApp({
        credential: cert(splitServiceAccount),
        projectId: resolvedProjectId || undefined,
      });
      credentialSource = 'split_env';
    } else if (isVercelRuntime && !hasGoogleApplicationCredentialsEnv) {
      // On Vercel there is no GCE metadata server; avoid silent applicationDefault() fallback
      // that makes /api/health falsely report ready while every Firestore call fails at runtime.
      // Still initialize with projectId so stateless verifyIdToken() continues to work.
      resolvedProjectId = projectId || null;
      firebaseApp = initializeApp({
        ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
      });
      credentialSource = 'none';
      initErrorCode = hasServiceAccountJsonEnv
        ? 'INVALID_SERVICE_ACCOUNT_JSON'
        : hasSplitClientEmailEnv || hasSplitPrivateKeyEnv
          ? 'INVALID_SPLIT_SERVICE_ACCOUNT'
          : 'CREDENTIALS_MISSING';
      initError =
        initErrorCode === 'INVALID_SERVICE_ACCOUNT_JSON'
          ? 'FIREBASE_SERVICE_ACCOUNT_JSON is set but could not be parsed as valid service-account JSON'
          : initErrorCode === 'INVALID_SPLIT_SERVICE_ACCOUNT'
            ? 'Split Firebase service-account env vars are incomplete or invalid'
            : 'Firebase Admin service-account credentials are not configured on Vercel';
      console.error(
        '[FirebaseAdmin] Missing usable service-account credentials on Vercel:',
        JSON.stringify({
          initErrorCode,
          hasServiceAccountJsonEnv,
          serviceAccountJsonParsed,
          hasSplitClientEmailEnv,
          hasSplitPrivateKeyEnv,
          splitEnvParsed,
          projectId: resolvedProjectId,
        })
      );
    } else {
      resolvedProjectId = projectId || null;
      firebaseApp = initializeApp({
        credential: applicationDefault(),
        ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
      });
      credentialSource = 'adc';
    }
    isInitialized = true;
  } else {
    firebaseApp = getApps()[0];
    resolvedProjectId = firebaseApp.options.projectId || projectId || null;
    credentialSource = jsonServiceAccount
      ? 'service_account_json'
      : splitServiceAccount
        ? 'split_env'
        : hasGoogleApplicationCredentialsEnv || !isVercelRuntime
          ? 'adc'
          : 'none';
    isInitialized = true;
  }

  if (isInitialized) {
    const envDbId = stripOuterQuotes(
      String(process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || '')
    );
    const configDbId = String((fallbackConfig as any).firestoreDatabaseId || '').trim();
    const candidateDbId = envDbId && !envDbId.startsWith('G-') ? envDbId : configDbId;
    resolvedDatabaseId = candidateDbId && !candidateDbId.startsWith('G-') ? candidateDbId : '(default)';

    auth = getAuth(firebaseApp);

    if (credentialSource !== 'none') {
      db =
        resolvedDatabaseId === '(default)'
          ? getFirestore(firebaseApp)
          : getFirestore(firebaseApp, resolvedDatabaseId);
      preferRestEnabled = isVercelRuntime;
      try {
        db.settings({
          ignoreUndefinedProperties: true,
          ...(preferRestEnabled ? { preferRest: true } : {}),
        });
      } catch {
        // Ignore if settings already applied on hot reload
      }
      console.log(
        `Firebase Admin SDK initialized successfully (source: ${credentialSource}, project: ${resolvedProjectId || 'unknown'}, database: ${resolvedDatabaseId}, preferRest: ${preferRestEnabled}).`
      );
    }
  }
} catch (error: any) {
  credentialSource = 'none';
  db = null;
  auth = null;
  initErrorCode = 'INIT_FAILED';
  initError = error?.message || String(error || 'Failed to initialize Firebase Admin SDK');
  console.warn('Firebase Admin SDK could not be initialized:', initError);
  console.warn(
    'Protected API endpoints will return 503 until FIREBASE_SERVICE_ACCOUNT_JSON, split service-account env vars, or valid ADC credentials are provided.'
  );
}

export const adminDb = db;
export const adminAuth = auth;
export const getAdminInitError = () => initError;
export const getAdminDiagnostics = (): FirebaseAdminDiagnostics => ({
  credentialSource,
  hasServiceAccountJsonEnv,
  serviceAccountJsonParsed,
  hasSplitClientEmailEnv,
  hasSplitPrivateKeyEnv,
  splitEnvParsed,
  hasGoogleApplicationCredentialsEnv,
  projectId: resolvedProjectId,
  projectIdMatchesConfig: Boolean(resolvedProjectId && configProjectId && resolvedProjectId === configProjectId),
  databaseId: resolvedDatabaseId,
  authInitialized: Boolean(auth),
  dbInitialized: Boolean(db),
  preferRest: preferRestEnabled,
  initErrorCode,
});
