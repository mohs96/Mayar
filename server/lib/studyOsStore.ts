import { adminDb } from './firebaseAdmin';
import { getSupabaseAdminClient } from './supabaseAdmin';
import { compactStudyOsState } from './studyOsEngine';
import type { PlatformAuthenticatedUser } from '../middleware/platformAuth';
import type { StoredStudyOsState } from '../../shared/studyOsTypes';

const USER_META_KEY = 'miyar_study_os';
const FIRESTORE_FIELD_KEY = 'miyarStudyOs';

// Bounded in-memory cache of issued diagnostic answer keys (strict server-side grading).
// Keyed by `${uid}:${textbookId}` -> Map<exerciseId, { correctOptionIndex, finalAnswer, unitId, chapterId, lessonTitle }>
export interface IssuedDiagnosticAnswerKey {
  correctOptionIndex: number;
  finalAnswer: string;
  unitId: string;
  chapterId: string;
  lessonTitle: string;
}

const diagnosticKeyCache = new Map<
  string,
  { issuedAtMs: number; keys: Map<string, IssuedDiagnosticAnswerKey> }
>();

export function cacheIssuedDiagnosticKeys(
  uid: string,
  textbookId: string,
  items: Array<{ exerciseId: string } & IssuedDiagnosticAnswerKey>
): void {
  const map = new Map<string, IssuedDiagnosticAnswerKey>();
  for (const it of items) {
    map.set(it.exerciseId, {
      correctOptionIndex: it.correctOptionIndex,
      finalAnswer: it.finalAnswer,
      unitId: it.unitId,
      chapterId: it.chapterId,
      lessonTitle: it.lessonTitle,
    });
  }
  const cacheKey = `${uid}:${textbookId}`;
  diagnosticKeyCache.set(cacheKey, { issuedAtMs: Date.now(), keys: map });
  if (diagnosticKeyCache.size > 400) {
    const oldestKey = diagnosticKeyCache.keys().next().value;
    if (oldestKey) diagnosticKeyCache.delete(oldestKey);
  }
}

export function getCachedDiagnosticKeys(
  uid: string,
  textbookId: string
): Map<string, IssuedDiagnosticAnswerKey> | null {
  const entry = diagnosticKeyCache.get(`${uid}:${textbookId}`);
  if (!entry) return null;
  if (Date.now() - entry.issuedAtMs > 6 * 60 * 60 * 1000) {
    diagnosticKeyCache.delete(`${uid}:${textbookId}`);
    return null;
  }
  return entry.keys;
}

/**
 * Resolve Supabase Auth user UUID if the authenticated platform user has one
 * directly or via public.profiles.firebase_uid.
 */
async function resolveSupabaseUserId(user: PlatformAuthenticatedUser): Promise<string | null> {
  if (user.supabaseUserId) return user.supabaseUserId;
  const supabase = getSupabaseAdminClient();
  if (!supabase || !user.uid) return null;

  try {
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .eq('firebase_uid', user.uid)
      .maybeSingle();
    if (data?.id) return String(data.id);
  } catch {
    // Non-fatal; falls back to Firestore user doc if available
  }
  return null;
}

function isValidStoredState(raw: any): raw is StoredStudyOsState {
  return Boolean(
    raw &&
      typeof raw === 'object' &&
      raw.profile &&
      typeof raw.profile.textbookId === 'string' &&
      raw.masteryByUnit &&
      typeof raw.masteryByUnit === 'object'
  );
}

/**
 * Load compact study_os_state with zero SQL migrations:
 * 1) Primary: Supabase Auth `user_metadata.miyar_study_os` (preserves all other metadata keys)
 * 2) Seamless fallback for pure Firebase-auth users without linked Supabase Auth UUID: Firestore `users/{uid}.miyarStudyOs`
 */
export async function loadStudyOsState(
  user: PlatformAuthenticatedUser
): Promise<{ state: StoredStudyOsState | null; storageBackend: 'supabase_user_metadata' | 'firestore_users' | 'none' }> {
  const supabase = getSupabaseAdminClient();
  const sbUserId = await resolveSupabaseUserId(user);

  if (supabase && sbUserId) {
    try {
      const { data, error } = await supabase.auth.admin.getUserById(sbUserId);
      if (!error && data?.user) {
        const meta = (data.user.user_metadata || {}) as Record<string, any>;
        const raw = meta[USER_META_KEY];
        if (isValidStoredState(raw)) {
          return { state: raw, storageBackend: 'supabase_user_metadata' };
        }
        return { state: null, storageBackend: 'supabase_user_metadata' };
      }
    } catch (err) {
      console.warn('[StudyOsStore] Supabase getUserById failed:', err);
    }
  }

  if (adminDb && user.uid) {
    try {
      const doc = await adminDb.collection('users').doc(user.uid).get();
      const raw = doc.exists ? doc.data()?.[FIRESTORE_FIELD_KEY] : null;
      if (isValidStoredState(raw)) {
        return { state: raw, storageBackend: 'firestore_users' };
      }
      return { state: null, storageBackend: 'firestore_users' };
    } catch (err) {
      console.warn('[StudyOsStore] Firestore read failed:', err);
    }
  }

  return { state: null, storageBackend: 'none' };
}

/**
 * Save compact study_os_state (`<= 14 KB`) preserving existing metadata keys.
 */
export async function saveStudyOsState(
  user: PlatformAuthenticatedUser,
  state: StoredStudyOsState
): Promise<{ state: StoredStudyOsState; storageBackend: 'supabase_user_metadata' | 'firestore_users' }> {
  const compact = compactStudyOsState(state);
  const supabase = getSupabaseAdminClient();
  const sbUserId = await resolveSupabaseUserId(user);

  if (supabase && sbUserId) {
    const { data: existing, error: getErr } = await supabase.auth.admin.getUserById(sbUserId);
    if (!getErr && existing?.user) {
      const prevMeta = (existing.user.user_metadata || {}) as Record<string, any>;
      const { error: updErr } = await supabase.auth.admin.updateUserById(sbUserId, {
        user_metadata: {
          ...prevMeta,
          [USER_META_KEY]: compact,
        },
      });
      if (updErr) {
        throw new Error(`تعذر حفظ خطتك الدراسية في Supabase: ${updErr.message}`);
      }
      return { state: compact, storageBackend: 'supabase_user_metadata' };
    }
  }

  if (adminDb && user.uid) {
    await adminDb.collection('users').doc(user.uid).set(
      { [FIRESTORE_FIELD_KEY]: compact },
      { merge: true }
    );
    return { state: compact, storageBackend: 'firestore_users' };
  }

  throw new Error('تعذر تحديد مخزن دائم لحفظ بيانات الخطة الدراسية لهذا الحساب.');
}
