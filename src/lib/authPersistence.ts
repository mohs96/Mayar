import {
  Auth,
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
} from 'firebase/auth';
import { BaseUser, Student } from '../types';

const REMEMBER_ME_KEY = 'miyar_remember_me_pref_v1';
const CACHED_PROFILE_KEY = 'miyar_auth_profile_cache_v1';

interface CachedAuthProfileRecord {
  uid: string;
  savedAt: number;
  profile: BaseUser | Student;
}

function getStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function getRememberMePreference(): boolean {
  const local = getStorage('local');
  if (!local) return true;
  try {
    const raw = local.getItem(REMEMBER_ME_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveRememberMePreference(rememberMe: boolean): void {
  const local = getStorage('local');
  if (!local) return;
  try {
    local.setItem(REMEMBER_ME_KEY, rememberMe ? '1' : '0');
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

/**
 * Applies Firebase Auth persistence strictly BEFORE signing in or registering.
 * - rememberMe === true  -> browserLocalPersistence (survives mobile tab close & restart)
 * - rememberMe === false -> browserSessionPersistence (cleared when tab/session ends)
 */
export async function applyAuthPersistence(auth: Auth, rememberMe: boolean): Promise<void> {
  saveRememberMePreference(rememberMe);
  try {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
  } catch (err) {
    // Do not block sign-in in restricted WebViews; Firebase will fall back to default persistence
    console.warn('[authPersistence] setPersistence fallback:', err);
  }
}

/**
 * Stores a non-sensitive user profile snapshot scoped to a verified Firebase UID.
 * Used ONLY as a resilient fallback when Firebase Auth confirms an active session
 * AND `/api/auth/me` fails with a transient network/5xx/timeout error.
 */
export function saveCachedAuthProfile(profile: BaseUser | Student, rememberMe: boolean): void {
  if (!profile?.uid) return;
  const payload: CachedAuthProfileRecord = {
    uid: profile.uid,
    savedAt: Date.now(),
    profile,
  };
  const serialized = JSON.stringify(payload);
  const local = getStorage('local');
  const session = getStorage('session');

  try {
    if (rememberMe) {
      local?.setItem(CACHED_PROFILE_KEY, serialized);
      session?.removeItem(CACHED_PROFILE_KEY);
    } else {
      session?.setItem(CACHED_PROFILE_KEY, serialized);
      local?.removeItem(CACHED_PROFILE_KEY);
    }
  } catch {
    // Ignore quota errors
  }
}

export function loadCachedAuthProfile(expectedUid: string): (BaseUser | Student) | null {
  if (!expectedUid) return null;
  const storages = [getStorage('session'), getStorage('local')];
  for (const store of storages) {
    if (!store) continue;
    try {
      const raw = store.getItem(CACHED_PROFILE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<CachedAuthProfileRecord>;
      if (
        parsed &&
        parsed.uid === expectedUid &&
        parsed.profile &&
        parsed.profile.uid === expectedUid &&
        parsed.profile.role
      ) {
        return parsed.profile;
      }
    } catch {
      // Corrupt entry — ignore
    }
  }
  return null;
}

export function clearCachedAuthProfile(): void {
  const local = getStorage('local');
  const session = getStorage('session');
  try {
    local?.removeItem(CACHED_PROFILE_KEY);
  } catch {
    // Ignore
  }
  try {
    session?.removeItem(CACHED_PROFILE_KEY);
  } catch {
    // Ignore
  }
}
