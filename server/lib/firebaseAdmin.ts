import { initializeApp, getApps, applicationDefault, cert, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fallbackConfig from '../../firebase-applet-config.json';

let db: FirebaseFirestore.Firestore | null = null;
let auth: ReturnType<typeof getAuth> | null = null;
let isInitialized = false;
let initError = '';

function parseServiceAccountFromJsonEnv(): ServiceAccount | null {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;

  const tryParse = (candidate: string): ServiceAccount | null => {
    try {
      const parsed = JSON.parse(candidate) as Record<string, any>;
      if (!parsed || typeof parsed !== 'object') return null;
      const privateKey =
        typeof parsed.private_key === 'string'
          ? parsed.private_key.replace(/\\n/g, '\n')
          : typeof parsed.privateKey === 'string'
            ? parsed.privateKey.replace(/\\n/g, '\n')
            : '';
      const clientEmail = String(parsed.client_email || parsed.clientEmail || '').trim();
      const projectId = String(parsed.project_id || parsed.projectId || '').trim();
      if (!privateKey || !clientEmail) return null;
      return {
        projectId: projectId || undefined,
        clientEmail,
        privateKey,
      };
    } catch {
      return null;
    }
  };

  // Support raw JSON string first, then base64-encoded JSON
  const direct = tryParse(raw);
  if (direct) return direct;

  try {
    const decoded = Buffer.from(raw, 'base64').toString('utf8');
    return tryParse(decoded);
  } catch {
    return null;
  }
}

function parseServiceAccountFromSplitEnv(): ServiceAccount | null {
  const clientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const rawPrivateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (!clientEmail || !rawPrivateKey) return null;

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const projectId = String(
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId || ''
  ).trim();

  return {
    projectId: projectId || undefined,
    clientEmail,
    privateKey,
  };
}

try {
  if (getApps().length === 0) {
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      fallbackConfig.projectId;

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
    const envDbId = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID;
    const configDbId = (fallbackConfig as any).firestoreDatabaseId;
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
  initError = error.message || 'Failed to initialize Firebase Admin SDK';
  console.warn('Firebase Admin SDK could not be initialized:', initError);
  console.warn(
    'Protected API endpoints will return 503 until FIREBASE_SERVICE_ACCOUNT_JSON, split service-account env vars, or valid ADC credentials are provided.'
  );
}

export const adminDb = db;
export const adminAuth = auth;
export const getAdminInitError = () => initError;
