import React, { createContext, useContext, useEffect, useRef } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { BaseUser, Student, StudentGender } from '../types';

export const PENDING_GENDER_STORAGE_KEY = 'mear_pending_signup_gender';

const AUTH_ME_TIMEOUT_MS = 15_000;
const AUTH_PREFS_TIMEOUT_MS = 5_000;

interface AuthContextType {
  refreshUser: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function extractServerErrorMessage(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return '';
    const json = await response.json().catch(() => null);
    if (json && typeof json.error === 'string') {
      return json.error.trim().slice(0, 220);
    }
    return '';
  } catch {
    return '';
  }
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
  // Sequence counter to prevent authentication race conditions
  const authSequenceRef = useRef(0);

  // Keep HTML data attribute synchronized with authenticated student's gender
  useEffect(() => {
    applyStudentGenderTheme(user?.role, user?.gender);
  }, [user?.role, user?.gender]);

  const fetchAuthoritativeUser = async (firebaseUser: FirebaseUser): Promise<boolean> => {
    const currentSeq = ++authSequenceRef.current;
    setLoading(true);

    try {
      // 1. Obtain current Firebase ID token
      const idToken = await firebaseUser.getIdToken();

      // Guard against race conditions: abort if a newer auth transition was initiated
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

      // 2. Call server-authoritative session bootstrap with 15s timeout
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), AUTH_ME_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch('/api/auth/me', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (currentSeq !== authSequenceRef.current) return false;

      // Case: 401 Unauthorized (invalid or expired token)
      if (response.status === 401) {
        const serverMsg = await extractServerErrorMessage(response);
        if (currentSeq !== authSequenceRef.current) return false;
        failAuth(
          serverMsg
            ? `انتهت صلاحية جلسة التحقق أو تعذر التحقق من الرمز المميز (${response.status}): ${serverMsg}`
            : `انتهت صلاحية جلسة التحقق أو تعذر التحقق من الرمز المميز (${response.status}).`
        );
        return false;
      }

      // Case: 403 Forbidden (no role document or unauthorized)
      if (response.status === 403) {
        const serverMsg = await extractServerErrorMessage(response);
        if (currentSeq !== authSequenceRef.current) return false;
        failAuth(
          `${serverMsg || 'لم يتم العثور على دور مصرح به لهذا الحساب في النظام.'} (${response.status})`
        );
        return false;
      }

      // Case: 500 / 503 Backend or Database error
      if (response.status >= 500) {
        const serverMsg = await extractServerErrorMessage(response);
        if (currentSeq !== authSequenceRef.current) return false;
        failAuth(
          serverMsg
            ? `تعذر الاتصال بخدمة التحقق من الخادم (${response.status}): ${serverMsg}`
            : `تعذر الاتصال بخدمة التحقق من الخادم (${response.status}). يرجى إعادة المحاولة لاحقاً.`
        );
        return false;
      }

      // Other unexpected statuses
      if (!response.ok) {
        const serverMsg = await extractServerErrorMessage(response);
        if (currentSeq !== authSequenceRef.current) return false;
        failAuth(
          serverMsg
            ? `فشل التحقق من الحساب مع الخادم (${response.status}): ${serverMsg}`
            : `فشل التحقق من الحساب مع الخادم (${response.status}).`
        );
        return false;
      }

      // Case: Firebase authenticated + backend authenticated + role returned
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        failAuth(`استجابة غير صالحة من خادم التحقق (${response.status}).`);
        return false;
      }

      const data = await response.json().catch(() => null);
      if (currentSeq !== authSequenceRef.current) return false;
      if (!data) {
        failAuth(`تعذر قراءة بيانات الجلسة من الخادم (${response.status}).`);
        return false;
      }

      if (!data.authenticated || !data.role) {
        failAuth('لم يتم العثور على دور صالح لهذا الحساب.');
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

      setUser(appUser);
      return true;
    } catch (err: any) {
      if (currentSeq !== authSequenceRef.current) return false;
      console.error('[AuthContext] Network or unexpected error:', err);
      if (err?.name === 'AbortError') {
        failAuth('انتهت مهلة الاتصال بخادم التحقق (15 ثانية). يرجى التحقق من الاتصال والمحاولة مجدداً.');
      } else {
        failAuth('تعذر الاتصال بالخادم. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.');
      }
      return false;
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        await fetchAuthoritativeUser(firebaseUser);
      } else {
        // Logged out / unauthenticated
        authSequenceRef.current++;
        logout();
      }
    });

    return () => unsubscribe();
  }, [setUser, setLoading, failAuth, logout]);

  const refreshUser = async (): Promise<boolean> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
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
