import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import fallbackConfig from '../../firebase-applet-config.json';

export const firebaseConfig = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY || fallbackConfig.apiKey,
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || fallbackConfig.authDomain,
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId,
  storageBucket: import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || fallbackConfig.storageBucket,
  messagingSenderId: import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || fallbackConfig.messagingSenderId,
  appId: import.meta.env?.VITE_FIREBASE_APP_ID || fallbackConfig.appId
};

export const googleOAuthClientId: string = String(
  import.meta.env?.VITE_GOOGLE_OAUTH_CLIENT_ID ||
    (fallbackConfig as any).oAuthClientId ||
    ''
).trim();

export interface FirebaseOAuthConfigValidation {
  valid: boolean;
  projectId: string;
  projectNumber: string;
  authDomain: string;
  oAuthClientId: string;
  clientIdMatchesProject: boolean;
  issues: string[];
}

export function validateFirebaseGoogleOAuthConfig(): FirebaseOAuthConfigValidation {
  const issues: string[] = [];
  const projectId = String(firebaseConfig.projectId || '').trim();
  const projectNumber = String(firebaseConfig.messagingSenderId || '').trim();
  const authDomain = String(firebaseConfig.authDomain || '').trim();
  const clientId = googleOAuthClientId;

  if (!projectId) issues.push('projectId مفقود في إعدادات Firebase.');
  if (!firebaseConfig.apiKey) issues.push('apiKey مفقود في إعدادات Firebase.');
  if (!authDomain) issues.push('authDomain مفقود في إعدادات Firebase.');
  if (!projectNumber) issues.push('messagingSenderId (رقم المشروع) مفقود في إعدادات Firebase.');

  const clientIdFormatOk = /^\d+-[a-z0-9._-]+\.apps\.googleusercontent\.com$/i.test(clientId);
  if (!clientId) {
    issues.push('oAuthClientId مفقود في ملف firebase-applet-config.json.');
  } else if (!clientIdFormatOk) {
    issues.push('صيغة oAuthClientId غير صحيحة (يجب أن تنتهي بـ .apps.googleusercontent.com).');
  }

  const clientPrefix = clientId.split('-')[0] || '';
  const clientIdMatchesProject =
    Boolean(projectNumber) && Boolean(clientPrefix) && clientPrefix === projectNumber;

  if (clientId && clientIdFormatOk && projectNumber && !clientIdMatchesProject) {
    issues.push(
      `رقم المشروع في oAuthClientId (${clientPrefix}) لا يطابق رقم مشروع Firebase (${projectNumber}).`
    );
  }

  return {
    valid: issues.length === 0,
    projectId,
    projectNumber,
    authDomain,
    oAuthClientId: clientId,
    clientIdMatchesProject,
    issues,
  };
}

const envDatabaseId = import.meta.env?.VITE_FIREBASE_DATABASE_ID;
const configDatabaseId = (fallbackConfig as any).firestoreDatabaseId;
const candidateDatabaseId =
  envDatabaseId && !envDatabaseId.startsWith('G-') ? envDatabaseId : configDatabaseId;
const safeDatabaseId =
  candidateDatabaseId && !candidateDatabaseId.startsWith('G-') ? candidateDatabaseId : '(default)';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

function initFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      safeDatabaseId
    );
  } catch {
    return getFirestore(app, safeDatabaseId);
  }
}

export const db = initFirestoreClient();
export const storage = getStorage(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
async function testConnection() {
  if (typeof window === 'undefined' || connectionTested) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionTested = true;

  const attemptCheck = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    if (auth.currentUser) {
      await auth.currentUser.getIdToken().catch(() => undefined);
    }
    await attemptCheck();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await attemptCheck();
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}

if (typeof window !== 'undefined') {
  const unsubscribe = onAuthStateChanged(auth, (user) => {
    if (user) {
      void testConnection();
      unsubscribe();
    }
  });
}
