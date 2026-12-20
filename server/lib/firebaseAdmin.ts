import { initializeApp, getApps, applicationDefault, cert, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fallbackConfig from '../../firebase-applet-config.json';

let db: FirebaseFirestore.Firestore | null = null;
let auth: ReturnType<typeof getAuth> | null = null;
let isInitialized = false;
let initError = '';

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
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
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

try {
  if (getApps().length === 0) {
    const projectId = stripOuterQuotes(
      String(
        process.env.FIREBASE_PROJECT_ID ||
          process.env.VITE_FIREBASE_PROJECT_ID ||
          fallbackConfig.projectId ||
          ''
      )
    );

    const jsonServiceAccount = parseServiceAccountFromJsonEnv();
    const splitServiceAccount = jsonServiceAccount ? null : parseServiceAccountFromSplitEnv();

    if (jsonServiceAccount) {
      initializeApp({
        credential: cert(jsonServiceAccount),
        projectId: jsonServiceAccount.projectId || projectId || undefined,
      });
    } else if (splitServiceAccount) {
      initializeApp({
        credential: cert(splitServiceAccount),
        projectId: splitServiceAccount.projectId || projectId || undefined,
      });
    } else {
      initializeApp({
        credential: applicationDefault(),
        ...(projectId ? { projectId } : {}),
      });
    }
    isInitialized = true;
  } else {
    isInitialized = true;
  }

  if (isInitialized) {
    const envDbId = stripOuterQuotes(
      String(process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || '')
    );
    const configDbId = String((fallbackConfig as any).firestoreDatabaseId || '').trim();
    const candidateDbId = envDbId && !envDbId.startsWith('G-') ? envDbId : configDbId;
    const targetDbId = candidateDbId && !candidateDbId.startsWith('G-') ? candidateDbId : '(default)';
    db = targetDbId === '(default)' ? getFirestore() : getFirestore(targetDbId);
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Ignore if settings already applied on hot reload
    }
    auth = getAuth();
    console.log(`Firebase Admin SDK initialized successfully (database: ${targetDbId}).`);
  }
} catch (error: any) {
  initError = error?.message || String(error || 'Failed to initialize Firebase Admin SDK');
  console.warn('Firebase Admin SDK could not be initialized:', initError);
  console.warn(
    'Protected API endpoints will return 503 until FIREBASE_SERVICE_ACCOUNT_JSON, split service-account env vars, or valid ADC credentials are provided.'
  );
}

export const adminDb = db;
export const adminAuth = auth;
export const getAdminInitError = () => initError;
