import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  hydrateSupabasePublicConfig,
  requireSupabaseClientAsync,
} from '../lib/supabase/client';
import {
  isBrowserOnline,
  mapSupabaseError,
  SupabaseAppError,
  withSupabaseRetry,
} from '../lib/supabase/errors';
import type { SupabaseAppRole, SupabaseProfile } from '../types/supabase';

export interface SupabaseAuthResult {
  user: User | null;
  session: Session | null;
  needsEmailVerification: boolean;
}

export interface SupabaseAccountSnapshot {
  user: User;
  role: SupabaseAppRole;
  profile: SupabaseProfile | null;
}

function assertValidEmail(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 180) {
    throw new SupabaseAppError({
      message: 'يرجى إدخال بريد إلكتروني صحيح.',
      code: 'INVALID_EMAIL',
      category: 'validation',
    });
  }
  return clean;
}

function assertValidPassword(password: string): string {
  const raw = String(password || '');
  if (raw.length < 6 || raw.length > 128) {
    throw new SupabaseAppError({
      message: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
      code: 'WEAK_PASSWORD',
      category: 'validation',
    });
  }
  return raw;
}

function ensureOnline(): void {
  if (!isBrowserOnline()) {
    throw new SupabaseAppError({
      message: 'لا يوجد اتصال بالإنترنت حالياً. تحقق من الشبكة ثم حاول مجدداً.',
      code: 'OFFLINE',
      category: 'offline',
      retryable: true,
    });
  }
}

export const supabaseAuthService = {
  /**
   * Registers a new student account in Supabase Auth.
   * Database trigger `handle_new_auth_user` strictly assigns `'student'` role.
   */
  async signUpWithEmail(params: {
    email: string;
    password: string;
    fullName: string;
    gender?: 'male' | 'female';
    redirectTo?: string;
  }): Promise<SupabaseAuthResult> {
    ensureOnline();
    const client = await requireSupabaseClientAsync();
    const email = assertValidEmail(params.email);
    const password = assertValidPassword(params.password);
    const fullName = String(params.fullName || '').trim().slice(0, 120);

    if (fullName.length < 2) {
      throw new SupabaseAppError({
        message: 'يرجى إدخال الاسم الكامل (حرفان على الأقل).',
        code: 'INVALID_NAME',
        category: 'validation',
      });
    }

    const emailRedirectTo =
      params.redirectTo ||
      (typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined);

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo,
        data: {
          full_name: fullName,
          ...(params.gender === 'male' || params.gender === 'female'
            ? { gender: params.gender }
            : {}),
        },
      },
    });

    if (error) {
      throw mapSupabaseError(error, 'تعذر إنشاء الحساب في Supabase حالياً.');
    }

    return {
      user: data.user,
      session: data.session,
      needsEmailVerification: Boolean(data.user && !data.session),
    };
  },

  /**
   * Signs in an existing user using email and password.
   */
  async signInWithEmail(params: {
    email: string;
    password: string;
  }): Promise<SupabaseAuthResult> {
    ensureOnline();
    const client = await requireSupabaseClientAsync();
    const email = assertValidEmail(params.email);
    const password = String(params.password || '');

    if (!password) {
      throw new SupabaseAppError({
        message: 'يرجى إدخال كلمة المرور.',
        code: 'MISSING_PASSWORD',
        category: 'validation',
      });
    }

    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      throw mapSupabaseError(error, 'فشل تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور.');
    }

    return {
      user: data.user,
      session: data.session,
      needsEmailVerification: false,
    };
  },

  /**
   * Sends a password recovery email via Supabase Auth.
   */
  async requestPasswordReset(emailInput: string, redirectTo?: string): Promise<void> {
    ensureOnline();
    const client = await requireSupabaseClientAsync();
    const email = assertValidEmail(emailInput);

    const targetRedirect =
      redirectTo ||
      (typeof window !== 'undefined' ? `${window.location.origin}/login?recovery=1` : undefined);

    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: targetRedirect,
    });

    if (error) {
      throw mapSupabaseError(error, 'تعذر إرسال رابط استعادة كلمة المرور. يرجى المحاولة لاحقاً.');
    }
  },

  /**
   * Completes password reset after user lands from recovery link (`PASSWORD_RECOVERY`).
   */
  async updatePassword(newPassword: string): Promise<User | null> {
    ensureOnline();
    const client = await requireSupabaseClientAsync();
    const password = assertValidPassword(newPassword);

    const { data, error } = await client.auth.updateUser({ password });
    if (error) {
      throw mapSupabaseError(error, 'تعذر تحديث كلمة المرور.');
    }
    return data.user;
  },

  /**
   * Signs out current Supabase session.
   */
  async signOut(): Promise<void> {
    const client = getSupabaseClient();
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) {
      throw mapSupabaseError(error, 'تعذر تسجيل الخروج بشكل كامل.');
    }
  },

  /**
   * Fetches the signed-in user's authoritative role (`student` | `teacher` | `admin`)
   * and own profile (strictly protected by RLS: `id = auth.uid()`).
   */
  async getCurrentAccount(): Promise<SupabaseAccountSnapshot | null> {
    await hydrateSupabasePublicConfig();
    const client = getSupabaseClient();
    if (!client) return null;

    return withSupabaseRetry(async () => {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw mapSupabaseError(sessionError);
      const user = sessionData.session?.user;
      if (!user) return null;

      const [roleRes, profileRes] = await Promise.all([
        client
          .from('user_roles')
          .select('role')
          .eq('user_id', user.id)
          .maybeSingle(),
        client
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle(),
      ]);

      if (roleRes.error) throw mapSupabaseError(roleRes.error);
      if (profileRes.error) throw mapSupabaseError(profileRes.error);

      const rawRole = roleRes.data?.role;
      const role: SupabaseAppRole =
        rawRole === 'admin' || rawRole === 'teacher' || rawRole === 'student'
          ? rawRole
          : 'student';

      return {
        user,
        role,
        profile: (profileRes.data as SupabaseProfile | null) ?? null,
      };
    });
  },

  /**
   * Allows the authenticated user to update ONLY safe non-privileged fields of their own profile.
   */
  async updateOwnProfile(updates: {
    full_name?: string;
    gender?: 'male' | 'female';
    governorate?: string;
    school?: string;
    section?: string;
    phone?: string;
    study_goal?: string;
  }): Promise<SupabaseProfile> {
    ensureOnline();
    const client = await requireSupabaseClientAsync();
    const { data: authData, error: authErr } = await client.auth.getUser();
    if (authErr || !authData.user) {
      throw mapSupabaseError(authErr, 'يرجى تسجيل الدخول لتحديث الملف الشخصي.');
    }

    const safeUpdates: Record<string, any> = {};
    if (typeof updates.full_name === 'string' && updates.full_name.trim().length >= 2) {
      safeUpdates.full_name = updates.full_name.trim().slice(0, 120);
    }
    if (updates.gender === 'male' || updates.gender === 'female') {
      safeUpdates.gender = updates.gender;
    }
    if (typeof updates.governorate === 'string') {
      safeUpdates.governorate = updates.governorate.trim().slice(0, 80);
    }
    if (typeof updates.school === 'string') {
      safeUpdates.school = updates.school.trim().slice(0, 200);
    }
    if (typeof updates.section === 'string') {
      safeUpdates.section = updates.section.trim().slice(0, 64);
    }
    if (typeof updates.phone === 'string') {
      safeUpdates.phone = updates.phone.trim().slice(0, 32);
    }
    if (typeof updates.study_goal === 'string') {
      safeUpdates.study_goal = updates.study_goal.trim().slice(0, 500);
    }

    const { data, error } = await client
      .from('profiles')
      .update(safeUpdates)
      .eq('id', authData.user.id)
      .select('*')
      .single();

    if (error) {
      throw mapSupabaseError(error, 'تعذر تحديث بيانات الملف الشخصي.');
    }

    return data as SupabaseProfile;
  },

  subscribeToAuthChanges(
    callback: (event: AuthChangeEvent, session: Session | null) => void
  ): () => void {
    const client = getSupabaseClient();
    if (!client) return () => {};
    const { data } = client.auth.onAuthStateChange(callback);
    return () => data.subscription.unsubscribe();
  },
};
