import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { auth } from '../../firebase/config';
import {
  applyAuthPersistence,
  getRememberMePreference,
  saveRememberMePreference,
} from '../../lib/authPersistence';
import { useAuthStore } from '../../store/authStore';
import { formatFirebaseGoogleError, useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n';
import {
  GoogleIcon,
  PasswordResetModal,
  PortalBrandMark,
  formatFirebaseAuthError,
  getRoleHomePath,
  isStaffRole,
  shouldUseDirectRedirect,
} from '../../components/auth/authPortalHelpers';

export function StaffLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState<boolean>(() => getRememberMePreference());

  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [showResetModal, setShowResetModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetSuccess, setResetSuccess] = useState('');
  const [resetError, setResetError] = useState('');

  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const isEn = language === 'en';
  const { refreshUser } = useAuth();
  const { user, isAuthenticated, authError, setAuthError, logout } = useAuthStore();

  // Route verified staff accounts straight to their role console
  React.useEffect(() => {
    if (isAuthenticated && user && isStaffRole(user.role)) {
      navigate(getRoleHomePath(user.role), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  React.useEffect(() => {
    if (authError) {
      setError(authError);
      setIsLoading(false);
    }
  }, [authError]);

  const syncAuthErrorAfterRefresh = (ok: boolean) => {
    if (ok) return;
    const state = useAuthStore.getState();
    if (state.isAuthenticated || state.isLoading) return;
    setError(state.authError || t('auth.sessionVerifyError'));
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setAuthError(null);
    setIsLoading(true);

    try {
      await applyAuthPersistence(auth, rememberMe);
      await signInWithEmailAndPassword(auth, email.trim(), password);
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'signin', t).message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setAuthError(null);
    setIsLoading(true);

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      await applyAuthPersistence(auth, rememberMe);
      if (shouldUseDirectRedirect()) {
        await signInWithRedirect(auth, provider);
        return;
      }
      await signInWithPopup(auth, provider);
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: any) {
          setError(formatFirebaseGoogleError(redirectErr));
          return;
        }
      }
      setError(formatFirebaseGoogleError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRetryVerification = async () => {
    setError('');
    setAuthError(null);
    setIsLoading(true);
    try {
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOutReset = async () => {
    setIsLoading(true);
    try {
      await signOut(auth);
    } catch {
      // Proceed to clear local state
    } finally {
      logout();
      setError('');
      setIsLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) {
      setResetError(t('auth.resetEmailRequired'));
      return;
    }

    setIsResetting(true);
    setResetError('');
    setResetSuccess('');

    try {
      await sendPasswordResetEmail(auth, resetEmail.trim());
      setResetSuccess(t('auth.resetSuccess', { email: resetEmail.trim() }));
    } catch (err: any) {
      setResetError(formatFirebaseAuthError(err, 'reset', t).message);
    } finally {
      setIsResetting(false);
    }
  };

  const restrictedNonStaffRole =
    isAuthenticated && user && !isStaffRole(user.role) ? user.role : null;

  return (
    <div className="min-h-screen bg-[#141026] text-[#F8F7FC] flex flex-col relative overflow-x-clip">
      {/* Subtle Obsidian-Iris Cartesian Blueprint Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(139, 133, 201, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(139, 133, 201, 0.08) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 w-[520px] h-[520px] opacity-[0.14]"
        viewBox="0 0 500 500"
        fill="none"
      >
        <circle cx="250" cy="250" r="210" stroke="#8B85C9" strokeWidth="1" />
        <circle cx="250" cy="250" r="130" stroke="#F0B775" strokeWidth="1" strokeDasharray="4 8" />
        <path d="M 40 250 H 460 M 250 40 V 460" stroke="#8B85C9" strokeWidth="0.9" />
      </svg>

      {/* Top Navigation */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 h-16 sm:h-20 flex items-center justify-between gap-4">
        <Link to="/" className="shrink-0">
          <PortalBrandMark variant="dark" size="sm" />
        </Link>
        <Link
          to="/"
          className="min-h-[40px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#B8B2D8] hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          <span>{isEn ? 'Public Home' : 'العودة إلى الرئيسية'}</span>
        </Link>
      </header>

      {/* Executive Console Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#F0B775]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{isEn ? 'Authorized Staff Access Only' : 'وصول مخصّص للكوادر المصرح لها'}</span>
            </div>
            <h1 className="font-cairo font-black text-2xl sm:text-[1.75rem] text-white leading-snug">
              بوابة الكوادر التعليمية والإدارة — مِعيار
            </h1>
            <div className="flex items-center justify-center gap-2.5 text-xs font-medium text-[#B8B2D8]">
              <span>الأستاذ</span>
              <span aria-hidden="true" className="text-[#8B85C9]">·</span>
              <span>المشرف التربوي</span>
              <span aria-hidden="true" className="text-[#8B85C9]">·</span>
              <span>إدارة المنصة</span>
            </div>
          </div>

          <div className="rounded-2xl bg-[#1F183B]/90 backdrop-blur-xl border border-[#8B85C9]/22 p-6 sm:p-7 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)] space-y-5">
            {/* Non-staff restricted access banner */}
            {restrictedNonStaffRole && (
              <div className="rounded-xl bg-[#2E2115]/90 border border-[#F0B775]/60 p-4 space-y-3 text-xs text-[#FBE7CC]">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-[#F0B775] shrink-0 mt-0.5" />
                  <div className="space-y-1 leading-relaxed">
                    <div className="font-bold text-[#F0B775]">
                      {isEn
                        ? 'This gate is restricted to staff accounts.'
                        : 'هذه البوابة مقصورة على الكوادر التعليمية والإدارية فقط.'}
                    </div>
                    <p>
                      {restrictedNonStaffRole === 'parent'
                        ? isEn
                          ? 'Your account is registered as a Parent. Please use the Parent Portal.'
                          : 'حسابك الحالي مسجّل كولي أمر. يرجى الانتقال إلى بوابة ولي الأمر.'
                        : isEn
                        ? 'Your account is registered as a Student. Please continue to your Student Workspace.'
                        : 'حسابك الحالي مسجّل كطالب. يرجى الانتقال إلى بوابة الطالب.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    to={restrictedNonStaffRole === 'parent' ? '/parent' : '/student'}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#F0B775] hover:bg-[#e8a85e] text-[#1E1B3A] px-4 py-2 font-black transition-colors"
                  >
                    <span>
                      {restrictedNonStaffRole === 'parent'
                        ? isEn
                          ? 'Go to Parent Portal'
                          : 'الانتقال إلى بوابة ولي الأمر'
                        : isEn
                        ? 'Go to Student Portal'
                        : 'الانتقال إلى بوابة الطالب'}
                    </span>
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOutReset}
                    disabled={isLoading}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/20 text-white px-3.5 py-2 font-bold transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('common.logout')}</span>
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3.5 bg-rose-950/55 text-rose-200 text-xs rounded-xl border border-rose-500/40 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="flex-1 font-medium leading-relaxed">{error}</div>
                </div>
                {Boolean(auth.currentUser) && !isAuthenticated && (
                  <div className="pt-2.5 border-t border-rose-500/25 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handleRetryVerification}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F0B775] bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg border border-rose-500/30 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t('common.retry')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handleSignOutReset}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#DDD8F3] bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg border border-[#8B85C9]/30 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t('common.logout')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <form className="space-y-4" onSubmit={handleLogin}>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#DDD8F3]">
                  {isEn ? 'Institutional Email' : 'البريد الإلكتروني الرسمي'}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  placeholder="staff@miyar.edu.iq"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full h-12 px-3.5 rounded-xl bg-[#141026] border border-[#8B85C9]/30 text-white placeholder:text-[#736D93] text-sm text-left outline-none focus:border-[#F0B775] transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#DDD8F3]">
                  {t('auth.password')}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full h-12 px-3.5 rounded-xl bg-[#141026] border border-[#8B85C9]/30 text-white placeholder:text-[#736D93] text-sm text-left outline-none focus:border-[#F0B775] transition-colors"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="flex items-center gap-2 text-[#B8B2D8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRememberMe(next);
                      saveRememberMePreference(next);
                    }}
                    className="rounded border-[#8B85C9]/40 bg-[#141026] text-[#F0B775] focus:ring-[#F0B775]"
                  />
                  <span>{t('auth.rememberMe')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setShowResetModal(true);
                  }}
                  className="text-[#F0B775] hover:underline font-bold cursor-pointer"
                >
                  {t('auth.forgotPassword')}
                </button>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[48px] mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#F0B775] hover:bg-[#e8a85e] text-[#1E1B3A] font-black text-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? (
                  <span>{t('auth.signingIn')}</span>
                ) : (
                  <>
                    <span>{isEn ? 'Sign in to Console' : 'تسجيل الدخول إلى لوحة التحكم'}</span>
                    <LogIn className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="relative py-1 text-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[#8B85C9]/20" />
              </div>
              <span className="relative bg-[#1F183B] px-3 text-xs text-[#918BB3] font-medium">
                {t('auth.googleDivider')}
              </span>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isLoading}
              className="w-full min-h-[46px] rounded-xl border border-[#8B85C9]/30 bg-[#141026]/80 hover:bg-[#191430] text-[#F8F7FC] font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
            >
              <GoogleIcon />
              <span>{t('auth.googleSignInBtn')}</span>
            </button>
          </div>

          <p className="text-center text-[11px] text-[#8E88AE] leading-relaxed">
            {isEn
              ? 'Public registration is disabled. Accounts are provisioned strictly by the platform administration.'
              : 'التسجيل العام غير متاح في هذه البوابة؛ تُمنح الصلاحيات من إدارة المنصة حصراً.'}
          </p>
        </div>
      </main>

      <PasswordResetModal
        open={showResetModal}
        email={resetEmail}
        onEmailChange={setResetEmail}
        onSubmit={handlePasswordReset}
        onClose={() => {
          setShowResetModal(false);
          setResetError('');
          setResetSuccess('');
        }}
        isResetting={isResetting}
        error={resetError}
        success={resetSuccess}
        variant="dark"
      />
    </div>
  );
}
