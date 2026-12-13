import React, { createContext, useContext, useEffect, useRef } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { BaseUser, Student, StudentGender } from '../types';

export const PENDING_GENDER_STORAGE_KEY = 'mear_pending_signup_gender';

interface AuthContextType {
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function applyStudentGenderTheme(role?: string, gender?: StudentGender) {
  if (typeof document === 'undefined') return;
  if (role === 'student' && (gender === 'male' || gender === 'female')) {
    document.documentElement.dataset.studentGender = gender;
  } else {
    delete document.documentElement.dataset.studentGender;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { user, setUser, setLoading, setAuthError } = useAuthStore();
  // Sequence counter to prevent authentication race conditions
  const authSequenceRef = useRef(0);

  // Keep HTML data attribute synchronized with authenticated student's gender
  useEffect(() => {
    applyStudentGenderTheme(user?.role, user?.gender);
  }, [user?.role, user?.gender]);

  const fetchAuthoritativeUser = async (firebaseUser: FirebaseUser) => {
    const currentSeq = ++authSequenceRef.current;
    setLoading(true);

    try {
      // 1. Obtain current Firebase ID token
      let idToken = await firebaseUser.getIdToken();

      // Guard against race conditions: abort if a newer auth transition was initiated
      if (currentSeq !== authSequenceRef.current) return;

      // Flush pending gender selected during registration if available
      const pendingGenderRaw =
        typeof window !== 'undefined' ? window.sessionStorage.getItem(PENDING_GENDER_STORAGE_KEY) : null;
      if (pendingGenderRaw === 'male' || pendingGenderRaw === 'female') {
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
          });
          window.sessionStorage.removeItem(PENDING_GENDER_STORAGE_KEY);
        } catch {
          // non-blocking
        }
      }

      // 2. Call server-authoritative session bootstrap
      const response = await fetch('/api/auth/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      });

      if (currentSeq !== authSequenceRef.current) return;

      // Explicit case handling:
      // Case: 401 Unauthorized (invalid or expired token)
      if (response.status === 401) {
        setAuthError('انتهت صلاحية جلسة التحقق أو تعذر التحقق من الرمز المميز.');
        setUser(null);
        setLoading(false);
        return;
      }

      // Case: 403 Forbidden (no role document or unauthorized)
      if (response.status === 403) {
        const errJson = await response.json().catch(() => ({}));
        setAuthError(
          errJson.error || 'لم يتم العثور على دور مصرح به لهذا الحساب في النظام.'
        );
        setUser(null);
        setLoading(false);
        return;
      }

      // Case: 500 / 503 Backend or Database error
      if (response.status >= 500) {
        setAuthError('تعذر الاتصال بخدمة التحقق من الخادم. يرجى إعادة المحاولة لاحقاً.');
        setUser(null);
        setLoading(false);
        return;
      }

      // Other unexpected statuses
      if (!response.ok) {
        setAuthError('فشل التحقق من الحساب مع الخادم.');
        setUser(null);
        setLoading(false);
        return;
      }

      // Case: Firebase authenticated + backend authenticated + role returned
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthError('استجابة غير صالحة من خادم التحقق.');
        setUser(null);
        setLoading(false);
        return;
      }

      const data = await response.json().catch(() => null);
      if (!data) {
        setAuthError('تعذر قراءة بيانات الجلسة من الخادم.');
        setUser(null);
        setLoading(false);
        return;
      }

      if (!data.authenticated || !data.role) {
        setAuthError('لم يتم العثور على دور صالح لهذا الحساب.');
        setUser(null);
        setLoading(false);
        return;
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
      setLoading(false);
    } catch (err: any) {
      // Network failure or unexpected connection error
      if (currentSeq !== authSequenceRef.current) return;
      console.error('[AuthContext] Network or unexpected error:', err);
      setAuthError('تعذر الاتصال بالخادم. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.');
      setUser(null);
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        await fetchAuthoritativeUser(firebaseUser);
      } else {
        // Logged out / unauthenticated
        authSequenceRef.current++;
        setUser(null);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [setUser, setLoading, setAuthError]);

  const refreshUser = async () => {
    const currentUser = auth.currentUser;
    if (currentUser) {
      await fetchAuthoritativeUser(currentUser);
    }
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
