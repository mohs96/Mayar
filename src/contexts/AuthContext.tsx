import React, { createContext, useContext, useEffect, useRef } from 'react';
import { getRedirectResult, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../firebase/config';
import { fetchWithRetry } from '../lib/api';
import {
  clearCachedAuthProfile,
  getRememberMePreference,
  loadCachedAuthProfile,
  saveCachedAuthProfile,
} from '../lib/authPersistence';
import { useAuthStore } from '../store/authStore';
import { BaseUser, Student, StudentGender } from '../types';

export const PENDING_GENDER_STORAGE_KEY = 'mear_pending_signup_gender';

const AUTH_ME_TIMEOUT_MS = 25_000;
const AUTH_ME_MAX_RETRIES = 2;
const AUTH_ME_RETRY_BASE_DELAY_MS = 600;
const AUTH_PREFS_TIMEOUT_MS = 5_000;

interface AuthContextType {
  refreshUser: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface ServerErrorPayload {
  message: string;
  code: string;
}

const KNOWN_AUTH_CODE_MESSAGES_AR: Record<string, string> = {
  MISSING_TOKEN: 'رمز المصادقة مفقود. يرجى تسجيل الدخول مجدداً.',
  INVALID_TOKEN: 'انتهت صلاحية جلسة التحقق أو أن الرمز المميز غير صالح. يرجى تسجيل الدخول مجدداً.',
  ADMIN_AUTH_UNCONFIGURED: 'خدمة التحقق من الهوية غير مهيأة على الخادم حالياً.',
  ADMIN_DB_UNCONFIGURED: 'قاعدة بيانات الخادم غير مهيأة للاتصال حالياً.',
  CREDENTIALS_MISSING: 'بيانات اعتماد Firebase Admin مفقودة في إعدادات الخادم (Vercel).',
  INVALID_SERVICE_ACCOUNT_JSON: 'صيغة FIREBASE_SERVICE_ACCOUNT_JSON غير صالحة في إعدادات الخادم.',
  INVALID_SPLIT_SERVICE_ACCOUNT: 'متغيرات بيانات اعتماد Firebase المقسمة غير مكتملة أو غير صالحة.',
  FIREBASE_CREDENTIALS_ERROR: 'بيانات اعتماد خادم Firebase مفقودة أو منتهية الصلاحية.',
  INIT_FAILED: 'تعذر تهيئة خدمة Firebase Admin على الخادم.',
  FIRESTORE_PERMISSION_DENIED: 'حساب الخدمة على الخادم لا يملك صلاحية الوصول إلى Firestore.',
  FIRESTORE_DATABASE_NOT_FOUND: 'لم يتم العثور على قاعدة بيانات Firestore المحددة في إعدادات الخادم.',
  FIRESTORE_QUOTA_EXCEEDED: 'تم تجاوز حصة استخدام Firestore اليومية مؤقتاً.',
  FIRESTORE_UNAVAILABLE: 'خدمة قاعدة البيانات غير متاحة مؤقتاً. يرجى إعادة المحاولة.',
  AUTH_LOOKUP_FAILED: 'حدث خطأ أثناء التحقق من بيانات الحساب في الخادم.',
  ROLE_NOT_FOUND: 'لم يتم العثور على دور مصرح به لهذا الحساب في النظام.',
  INVALID_ROLE: 'الدور المعيّن لهذا الحساب غير صالح في النظام.',
  SERVER_INIT_FAILED: 'تعذر تهيئة خادم الواجهة البرمجية على Vercel.',
  BUNDLE_EXPORT_INVALID: 'ملف حزمة الخادم غير مكتمل أو لا يصدّر معالج Express صالحاً.',
  RUNTIME_REQUIRE_ESM: 'تعارض بيئة تشغيل Node.js على الخادم (ERR_REQUIRE_ESM).',
};

export function formatUnauthorizedDomainMessage(): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  return host
    ? `هذا النطاق (${host}) غير مصرح له بتسجيل الدخول عبر Google. يرجى إضافته في Firebase Console ← Authentication ← Settings ← Authorized domains.`
    : 'هذا النطاق غير مصرح له بتسجيل الدخول عبر Google في إعدادات Firebase الحالية.';
}

export function formatFirebaseGoogleError(err: any): string {
  const code = String(err?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'تم إغلاق نافذة تسجيل الدخول.';
  }
  if (code === 'auth/popup-blocked') {
    return 'قام المتصفح بحظر النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مجدداً.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'هذا البريد الإلكتروني مسجل بطريقة دخول أخرى. يرجى تسجيل الدخول بالبريد وكلمة المرور.';
  }
  if (code === 'auth/unauthorized-domain') {
    return formatUnauthorizedDomainMessage();
  }
  if (code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بخدمة المصادقة. يرجى التحقق من اتصال الإنترنت والمحاولة مجدداً.';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'بيئة المتصفح الحالية لا تدعم نافذة تسجيل الدخول المنبثقة.';
  }
  return 'تعذر تسجيل الدخول بواسطة Google. يرجى المحاولة مرة أخرى أو استخدام البريد الإلكتروني وكلمة المرور.';
}

async function extractServerError(response: Response): Promise<ServerErrorPayload> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return { message: '', code: '' };
    const json = await response.json().catch(() => null);
    if (!json || typeof json !== 'object') return { message: '', code: '' };
    const message = typeof json.error === 'string' ? json.error.trim().slice(0, 220) : '';
    const code = typeof json.code === 'string' ? json.code.trim().slice(0, 64) : '';
    return { message, code };
  } catch {
    return { message: '', code: '' };
  }
}

function formatAuthMeError(status: number, code: string, serverMsg: string): string {
  const friendlyAr = (code && KNOWN_AUTH_CODE_MESSAGES_AR[code]) || '';
  const codeSuffix = code ? ` [${code}]` : '';

  if (friendlyAr) {
    return `${friendlyAr} (${status})${codeSuffix}`;
  }

  const cleanServerMsg = serverMsg && code ? serverMsg.replace(`[${code}]`, '').trim() : serverMsg;

  if (status === 401) {
    return cleanServerMsg
      ? `انتهت صلاحية جلسة التحقق أو تعذر التحقق من الرمز المميز (${status})${codeSuffix}: ${cleanServerMsg}`
      : `انتهت صلاحية جلسة التحقق أو تعذر التحقق من الرمز المميز (${status})${codeSuffix}.`;
  }

  if (status === 403) {
    return `${cleanServerMsg || 'لم يتم العثور على دور مصرح به لهذا الحساب في النظام.'} (${status})${codeSuffix}`;
  }

  if (status >= 500) {
    return cleanServerMsg
      ? `تعذر الاتصال بخدمة التحقق من الخادم (${status})${codeSuffix}: ${cleanServerMsg}`
      : `تعذر الاتصال بخدمة التحقق من الخادم (${status})${codeSuffix}. يرجى إعادة المحاولة لاحقاً.`;
  }

  return cleanServerMsg
    ? `فشل التحقق من الحساب مع الخادم (${status})${codeSuffix}: ${cleanServerMsg}`
    : `فشل التحقق من الحساب مع الخادم (${status})${codeSuffix}.`;
}

export function applyStudentGenderTheme(role?: string, gender?: StudentGender) {
  if (typeof document === 'undefined') return;
  if (role === 'student' && (gender === 'male' || gender === 'female')) {
    document.documentElement.dataset.studentGender = gender;
  } else {
    delete document.documentElement.dataset.studentGender;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { user, setUser, setLoading, failAuth, logout } = useAuthStore();
  // Sequence counter to prevent stale writes across sign-out / account-switch transitions
  const authSequenceRef = useRef(0);
  // Deduplicates concurrent /api/auth/me calls for the same Firebase UID (e.g., onAuthStateChanged + refreshUser)
  const inFlightAuthRef = useRef<{ uid: string; promise: Promise<boolean> } | null>(null);
  const redirectCheckedRef = useRef(false);

  // Keep HTML data attribute synchronized with authenticated student's gender
  useEffect(() => {
    applyStudentGenderTheme(user?.role, user?.gender);
  }, [user?.role, user?.gender]);

  const callAuthMe = async (token: string): Promise<Response> => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), AUTH_ME_TIMEOUT_MS);
    try {
      return await fetchWithRetry(
        '/api/auth/me',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        },
        AUTH_ME_MAX_RETRIES,
        AUTH_ME_RETRY_BASE_DELAY_MS
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const handleTransientFailure = (firebaseUser: FirebaseUser, message: string): void => {
    const existingUser = useAuthStore.getState().user;
    if (existingUser && existingUser.uid === firebaseUser.uid) {
      // Preserve active in-memory session on transient network/5xx/timeout errors
      useAuthStore.setState({ isLoading: false, authError: message, isTransientError: true });
      return;
    }

    const cachedProfile = loadCachedAuthProfile(firebaseUser.uid);
    if (cachedProfile) {
      // Hydrate last verified snapshot strictly matching active Firebase UID
      useAuthStore.setState({
        user: cachedProfile,
        isAuthenticated: true,
        isLoading: false,
        authError: message,
        isTransientError: true,
      });
      return;
    }

    // No cached snapshot yet, but Firebase session IS active: mark transient so RoleGuard shows retry UI instead of kicking to /login
    failAuth(message, true);
  };

  const fetchAuthoritativeUser = (firebaseUser: FirebaseUser): Promise<boolean> => {
    if (inFlightAuthRef.current && inFlightAuthRef.current.uid === firebaseUser.uid) {
      return inFlightAuthRef.current.promise;
    }

    const currentSeq = ++authSequenceRef.current;
    // Keep existing user rendered silently if re-validating same UID to avoid UI flicker on mobile wake
    const existingUid = useAuthStore.getState().user?.uid;
    if (existingUid !== firebaseUser.uid) {
      setLoading(true);
    }

    const promise = (async (): Promise<boolean> => {
      try {
        // 1. Obtain current Firebase ID token
        let idToken = await firebaseUser.getIdToken();

        // Guard against sign-out or account switch
        if (currentSeq !== authSequenceRef.current) return false;

        // Flush pending gender selected during registration if available
        const pendingGenderRaw =
          typeof window !== 'undefined' ? window.sessionStorage.getItem(PENDING_GENDER_STORAGE_KEY) : null;
        if (pendingGenderRaw === 'male' || pendingGenderRaw === 'female') {
          const prefsController = new AbortController();
          const prefsTimeout = window.setTimeout(() => prefsController.abort(), AUTH_PREFS_TIMEOUT_MS);
          try {
            await fetch('/api/auth/me/preferences', {
              method: 'PATCH',
              headers: {
                Authorization: `Bearer ${idToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                gender: pendingGenderRaw,
                fullName: firebaseUser.displayName || undefined,
              }),
              signal: prefsController.signal,
            });
            window.sessionStorage.removeItem(PENDING_GENDER_STORAGE_KEY);
          } catch {
            // non-blocking
          } finally {
            window.clearTimeout(prefsTimeout);
          }
        }

        if (currentSeq !== authSequenceRef.current) return false;

        // 2. Call server-authoritative session bootstrap with 25s timeout + cold-start retries
        let response = await callAuthMe(idToken);
        if (currentSeq !== authSequenceRef.current) return false;

        // 3. On 401 (possible stale ID token after mobile sleep), force-refresh token ONCE and retry
        if (response.status === 401) {
          try {
            idToken = await firebaseUser.getIdToken(true);
            if (currentSeq !== authSequenceRef.current) return false;
            response = await callAuthMe(idToken);
            if (currentSeq !== authSequenceRef.current) return false;
          } catch (refreshErr: any) {
            if (currentSeq !== authSequenceRef.current) return false;
            const refreshCode = String(refreshErr?.code || '');
            if (refreshCode === 'auth/network-request-failed' || refreshCode === 'auth/internal-error') {
              handleTransientFailure(
                firebaseUser,
                'تعذر تحديث رمز الجلسة مؤقتاً بسبب الاتصال [NETWORK_ERROR]. يرجى إعادة المحاولة.'
              );
              return false;
            }
            clearCachedAuthProfile();
            failAuth(formatAuthMeError(401, 'INVALID_TOKEN', ''), false);
            return false;
          }
        }

        if (!response.ok) {
          const { message: serverMsg, code } = await extractServerError(response);
          if (currentSeq !== authSequenceRef.current) return false;
          const formatted = formatAuthMeError(response.status, code, serverMsg);

          // Confirmed 401 (after refresh retry) or 403 -> clear cached snapshot & deny access
          if (response.status === 401 || response.status === 403) {
            clearCachedAuthProfile();
            failAuth(formatted, false);
            return false;
          }

          // Transient 5xx / 429 / gateway failure -> preserve valid active session
          if (response.status >= 500 || response.status === 429 || response.status === 408) {
            handleTransientFailure(firebaseUser, formatted);
            return false;
          }

          failAuth(formatted, false);
          return false;
        }

        // Case: Firebase authenticated + backend authenticated + role returned
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          // Often a transient HTML cold-start / proxy page on mobile
          handleTransientFailure(
            firebaseUser,
            `استجابة غير صالحة من خادم التحقق (${response.status}) [INVALID_RESPONSE].`
          );
          return false;
        }

        const data = await response.json().catch(() => null);
        if (currentSeq !== authSequenceRef.current) return false;
        if (!data) {
          handleTransientFailure(
            firebaseUser,
            `تعذر قراءة بيانات الجلسة من الخادم (${response.status}) [INVALID_JSON].`
          );
          return false;
        }

        if (!data.authenticated || !data.role) {
          clearCachedAuthProfile();
          failAuth('لم يتم العثور على دور صالح لهذا الحساب [ROLE_NOT_FOUND].', false);
          return false;
        }

        // Authoritative user state from backend
        const appUser: BaseUser | Student = (data.profile || {
          id: data.uid,
          uid: data.uid,
          fullName: firebaseUser.displayName || 'مستخدم',
          email: data.email || firebaseUser.email || '',
          role: data.role,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }) as any;

        appUser.role = data.role;
        appUser.uid = data.uid;
        appUser.id = appUser.id || data.uid;
        appUser.photoURL = appUser.photoURL || firebaseUser.photoURL || undefined;
        appUser.authProvider =
          appUser.authProvider || firebaseUser.providerData?.[0]?.providerId || undefined;

        saveCachedAuthProfile(appUser, getRememberMePreference());
        setUser(appUser);
        return true;
      } catch (err: any) {
        if (currentSeq !== authSequenceRef.current) return false;
        console.error('[AuthContext] Network or unexpected error:', err);
        const msg =
          err?.name === 'AbortError'
            ? 'انتهت مهلة الاتصال بخادم التحقق (25 ثانية) [AUTH_TIMEOUT]. يرجى إعادة المحاولة.'
            : 'تعذر الاتصال بالخادم [NETWORK_ERROR]. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.';
        handleTransientFailure(firebaseUser, msg);
        return false;
      }
    })();

    inFlightAuthRef.current = { uid: firebaseUser.uid, promise };
    void promise.finally(() => {
      if (inFlightAuthRef.current?.promise === promise) {
        inFlightAuthRef.current = null;
      }
    });

    return promise;
  };

  useEffect(() => {
    if (!redirectCheckedRef.current) {
      redirectCheckedRef.current = true;
      void getRedirectResult(auth)
        .then(async (result) => {
          if (result?.user) {
            await fetchAuthoritativeUser(result.user);
          }
        })
        .catch((err: any) => {
          console.warn('[AuthContext] Redirect sign-in result error:', err?.code || err?.message);
          failAuth(formatFirebaseGoogleError(err));
        });
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        await fetchAuthoritativeUser(firebaseUser);
      } else {
        // Logged out / unauthenticated
        authSequenceRef.current++;
        inFlightAuthRef.current = null;
        clearCachedAuthProfile();
        logout();
      }
    });

    return () => unsubscribe();
  }, [setUser, setLoading, failAuth, logout]);

  const refreshUser = async (): Promise<boolean> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      clearCachedAuthProfile();
      logout();
      return false;
    }
    return fetchAuthoritativeUser(currentUser);
  };

  return (
    <AuthContext.Provider value={{ refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
