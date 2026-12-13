import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fallbackConfig from '../../firebase-applet-config.json';

let db: FirebaseFirestore.Firestore | null = null;
let auth: ReturnType<typeof getAuth> | null = null;
let isInitialized = false;
let initError = '';

try {
  if (getApps().length === 0) {
    const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || fallbackConfig.projectId;
    
    initializeApp({
      credential: applicationDefault(),
      ...(projectId ? { projectId } : {})
    });
    isInitialized = true;
  } else {
    isInitialized = true;
  }

  if (isInitialized) {
    const envDbId = process.env.VITE_FIREBASE_DATABASE_ID;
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
  console.warn('Grading endpoints will return 503 until valid ADC credentials are provided.');
}

export const adminDb = db;
export const adminAuth = auth;
export const getAdminInitError = () => initError;
