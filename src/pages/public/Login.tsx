import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../../firebase/config';
import {
  applyAuthPersistence,
  clearCachedAuthProfile,
  getRememberMePreference,
  saveRememberMePreference,
} from '../../lib/authPersistence';
import { useAuthStore } from '../../store/authStore';
import {
  PENDING_GENDER_STORAGE_KEY,
  applyStudentGenderTheme,
  formatFirebaseGoogleError,
  useAuth,
} from '../../contexts/AuthContext';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { useTranslation } from '../../i18n';
import { StudentGender } from '../../types';
import {
  GoogleIcon,
  PasswordResetModal,
  PortalBrandMark,
  formatFirebaseAuthError,
  getRoleHomePath,
  shouldUseDirectRedirect,
} from '../../components/auth/authPortalHelpers';

export function Login() {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');

  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<StudentGender | ''>('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState<boolean>(() => getRememberMePreference());

  const [error, setError] = useState('');
  const [isCredentialError, setIsCredentialError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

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

  React.useEffect(() => {
    if (isAuthenticated && user) {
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
    setSuccessMessage('');
    setIsCredentialError(false);
    setAuthError(null);
    setIsLoading(true);

    try {
      await applyAuthPersistence(auth, rememberMe);
      await signInWithEmailAndPassword(auth, email.trim(), password);
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } catch (err: any) {
      const formatted = formatFirebaseAuthError(err, 'signin', t);
      setIsCredentialError(formatted.isCredentialError);
      setError(formatted.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setIsCredentialError(false);
    setAuthError(null);

    if (gender !== 'male' && gender !== 'female') {
      setError(t('auth.genderRequiredError'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('auth.passwordMismatchError'));
      return;
    }

    if (password.length < 6) {
      setError(t('auth.passwordMinLengthError'));
      return;
    }

    setIsLoading(true);

    try {
      window.sessionStorage.setItem(PENDING_GENDER_STORAGE_KEY, gender);
      applyStudentGenderTheme('student', gender);
      await applyAuthPersistence(auth, rememberMe);
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (fullName.trim() && userCredential.user) {
        await updateProfile(userCredential.user, {
          displayName: fullName.trim(),
        });
      }
      const ok = await refreshUser();
      if (ok) {
        setSuccessMessage(t('auth.registerSuccess'));
      } else {
        syncAuthErrorAfterRefresh(ok);
      }
    } catch (err: any) {
      const formatted = formatFirebaseAuthError(err, 'register', t);
      setError(formatted.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRetryVerification = async () => {
    setError('');
    setSuccessMessage('');
    setIsCredentialError(false);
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
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(PENDING_GENDER_STORAGE_KEY);
      }
      clearCachedAuthProfile();
      await signOut(auth);
    } catch {
      // Proceed to clear local state even if remote sign-out fails
    } finally {
      logout();
      setError('');
      setSuccessMessage('');
      setIsCredentialError(false);
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setSuccessMessage('');
    setIsCredentialError(false);
    setAuthError(null);
    setIsLoading(true);

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      if (mode === 'register' && (gender === 'male' || gender === 'female')) {
        window.sessionStorage.setItem(PENDING_GENDER_STORAGE_KEY, gender);
        applyStudentGenderTheme('student', gender);
      }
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

  const themePreviewLabel =
    gender === 'male'
      ? isEn
        ? 'Preview: Classic Blue student workspace'
        : 'معاينة المظهر: الأزرق الملكي المعتمد للطلاب'
      : gender === 'female'
      ? isEn
        ? 'Preview: Academic Rose student workspace'
        : 'معاينة المظهر: الوردي الأكاديمي المعتمد للطالبات'
      : isEn
      ? 'Select your preferred workspace theme when creating an account'
      : 'يتكيّف لون مساحتك تلقائياً بعد اختيار الطالب أو الطالبة';

  return (
    <div className="min-h-screen bg-[#F8F7FC] text-[#1E1B3A] grid grid-cols-1 lg:grid-cols-12 overflow-x-clip">
      {/* Right Panel (RTL Start) — Clean Student Auth Form */}
      <div className="lg:col-span-7 flex flex-col justify-between min-h-screen">
        {/* Compact Header */}
        <header className="w-full max-w-2xl mx-auto px-5 sm:px-8 h-16 sm:h-20 flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <PortalBrandMark variant="light" size="sm" />
          </Link>
          <div className="flex items-center gap-3">
            <LanguageSwitcher />
            <Link
              to="/"
              className="min-h-[40px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#4E4A6E] hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4 ltr:rotate-180" />
              <span>{t('nav.home')}</span>
            </Link>
          </div>
        </header>

        {/* Mobile Compact Deep Iris Banner */}
        <div className="lg:hidden mx-5 mb-2 rounded-2xl bg-[#4D3C82] text-white px-5 py-4 flex items-center justify-between gap-3 relative overflow-hidden">
          <div className="space-y-0.5 relative z-10">
            <div className="text-[11px] font-bold text-[#F0B775]">
              {isEn ? 'Student Portal' : 'بوابة الطالب'}
            </div>
            <div className="font-cairo font-bold text-sm">
              {isEn ? '6th Scientific Mathematics' : 'رياضيات السادس الإعدادي العلمي'}
            </div>
          </div>
          <div className="relative z-10 text-xs [&_.katex]:text-[#F0B775]" dir="ltr">
            <MathMarkdown inline content="$e^{i\pi}+1=0$" />
          </div>
        </div>

        {/* Centered Form */}
        <main className="flex-1 flex items-center justify-center px-5 sm:px-8 py-6">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#4D3C82]">
                {isEn ? 'Student Access · Miyar' : 'بوابة الطالب · مِعيار'}
              </p>
              <h1 className="font-cairo font-black text-2xl sm:text-3xl text-[#1E1B3A] leading-snug">
                {mode === 'signin'
                  ? isEn
                    ? 'Welcome back to your workspace'
                    : 'مرحباً بعودتك إلى مساحتك الدراسية'
                  : t('auth.registerNew')}
              </h1>
              <p className="text-sm text-[#5E597D]">
                {mode === 'signin' ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
              </p>
            </div>

            {/* Mode Switch Segmented Control */}
            <div
              className="flex bg-[#EFEBF7] p-1 rounded-xl border border-[#DFD9F0]"
              role="tablist"
              aria-label={isEn ? 'Auth mode' : 'وضع المصادقة'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setIsCredentialError(false);
                }}
                className={`flex-1 min-h-[42px] text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-white text-[#4D3C82] shadow-xs'
                    : 'text-[#5E597D] hover:text-[#1E1B3A]'
                }`}
              >
                {t('auth.login')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => {
                  setMode('register');
                  setError('');
                  setIsCredentialError(false);
                }}
                className={`flex-1 min-h-[42px] text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-[#4D3C82] shadow-xs'
                    : 'text-[#5E597D] hover:text-[#1E1B3A]'
                }`}
              >
                {t('auth.registerNew')}
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-[#DDD9EE] p-5 sm:p-6 shadow-[0_14px_38px_-24px_rgba(77,60,130,0.18)] space-y-4">
              {error && (
                <div className="p-3.5 bg-rose-50 text-rose-800 text-xs rounded-xl border border-rose-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="flex-1 font-medium leading-relaxed">{error}</div>
                  </div>

                  {Boolean(auth.currentUser) && !isAuthenticated && (
                    <div className="pt-2.5 border-t border-rose-200/70 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={handleRetryVerification}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4D3C82] hover:bg-[#F3F1FA] bg-white px-3 py-1.5 rounded-lg border border-rose-200 disabled:opacity-60 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t('common.retry')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={handleSignOutReset}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4E4A6E] hover:bg-[#F8F7FC] bg-white px-3 py-1.5 rounded-lg border border-[#DDD9EE] disabled:opacity-60 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{t('common.logout')}</span>
                      </button>
                    </div>
                  )}

                  {isCredentialError && mode === 'signin' && (
                    <div className="pt-2.5 border-t border-rose-200/70 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-rose-700 font-medium">
                        {t('auth.noAccountYet')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('register');
                          setError('');
                          setIsCredentialError(false);
                        }}
                        className="text-xs font-bold text-[#4D3C82] hover:underline bg-white px-2.5 py-1 rounded-lg border border-rose-200 cursor-pointer"
                      >
                        {t('auth.registerNew')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {successMessage && (
                <div className="p-3.5 bg-emerald-50 text-emerald-800 text-xs rounded-xl border border-emerald-200 flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{successMessage}</span>
                </div>
              )}

              <form
                className="space-y-3.5"
                onSubmit={mode === 'signin' ? handleLogin : handleRegister}
              >
                {mode === 'register' && (
                  <>
                    <Input
                      label={t('auth.fullName')}
                      type="text"
                      placeholder={t('auth.fullNamePlaceholder')}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="h-12 text-base sm:text-sm"
                      required
                    />

                    <div>
                      <label className="text-xs font-bold text-[#353057] block mb-1.5">
                        {t('auth.selectGenderLabel')}
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setGender('male');
                            applyStudentGenderTheme('student', 'male');
                          }}
                          className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                            gender === 'male'
                              ? 'border-blue-700 bg-blue-50 text-blue-950'
                              : 'border-[#DDD9EE] bg-[#F8F7FC] text-[#4E4A6E] hover:border-[#8B85C9]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{t('auth.maleOption')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGender('female');
                            applyStudentGenderTheme('student', 'female');
                          }}
                          className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                            gender === 'female'
                              ? 'border-pink-700 bg-pink-50 text-pink-950'
                              : 'border-[#DDD9EE] bg-[#F8F7FC] text-[#4E4A6E] hover:border-[#8B85C9]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full bg-pink-600 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{t('auth.femaleOption')}</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <Input
                  label={t('auth.email')}
                  type="email"
                  placeholder="example@gmail.com"
                  dir="ltr"
                  className="h-12 text-left font-sans text-base sm:text-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />

                <Input
                  label={t('auth.password')}
                  type="password"
                  placeholder="••••••••"
                  dir="ltr"
                  className="h-12 text-left font-sans text-base sm:text-sm"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                {mode === 'register' && (
                  <Input
                    label={t('auth.confirmPassword')}
                    type="password"
                    placeholder="••••••••"
                    dir="ltr"
                    className="h-12 text-left font-sans text-base sm:text-sm"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                )}

                {mode === 'signin' && (
                  <div className="flex items-center justify-between text-xs pt-1">
                    <label className="flex items-center gap-2 text-[#4E4A6E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setRememberMe(next);
                          saveRememberMePreference(next);
                        }}
                        className="rounded border-[#C9C3E3] text-[#4D3C82] focus:ring-[#4D3C82]"
                      />
                      <span>{t('auth.rememberMe')}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setShowResetModal(true);
                      }}
                      className="text-[#4D3C82] hover:underline font-bold cursor-pointer"
                    >
                      {t('auth.forgotPassword')}
                    </button>
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full mt-2 min-h-[46px] bg-[#4D3C82] hover:bg-[#3A2C66] text-white font-bold text-sm gap-2 rounded-xl"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    t('auth.signingIn')
                  ) : mode === 'signin' ? (
                    <>
                      <span>{t('auth.loginAction')}</span>
                      <LogIn className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <span>{t('auth.registerAndEnter')}</span>
                      <UserPlus className="w-4 h-4" />
                    </>
                  )}
                </Button>
              </form>

              <div className="relative py-1 text-center">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-[#ECE9F6]" />
                </div>
                <span className="relative bg-white px-3 text-xs text-[#7B7699] font-medium">
                  {t('auth.googleDivider')}
                </span>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
                className="w-full min-h-[46px] rounded-xl border border-[#CFC9E8] bg-white hover:bg-[#F8F7FC] text-[#1E1B3A] font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <GoogleIcon />
                <span>
                  {mode === 'signin' ? t('auth.googleSignInBtn') : t('auth.googleRegisterBtn')}
                </span>
              </button>
            </div>

            {/* Activation Callout */}
            <div className="rounded-2xl bg-[#EFEBF7] border border-[#DFD9F0] px-5 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-[#B46914] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#1E1B3A]">
                    {isEn
                      ? 'New student with a subscription code?'
                      : 'طالب جديد ولديك كود اشتراك؟'}
                  </div>
                  <p className="text-[11px] text-[#5E597D]">
                    {isEn ? 'Activate your account in seconds.' : 'فعّل حسابك الآن للوصول الكامل.'}
                  </p>
                </div>
              </div>
              <Link
                to="/activate"
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                <span>{isEn ? 'Activate now' : 'فعّل حسابك الآن'}</span>
                <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
              </Link>
            </div>

            {/* Single Parent Portal Switcher (NO Staff Links on Student Gate) */}
            <div className="flex items-center justify-between gap-4 pt-1 text-xs">
              <Link
                to="/login/parent"
                className="font-bold text-[#4D3C82] hover:underline inline-flex items-center gap-1.5"
              >
                <span>
                  {isEn
                    ? 'Are you a parent? Enter your portal'
                    : 'هل أنت ولي أمر؟ ادخل من بوابتك'}
                </span>
                <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
              </Link>
              <Link to="/privacy" className="text-[#6B668A] hover:text-[#1E1B3A] transition-colors">
                {t('auth.privacyPolicyLink')}
              </Link>
            </div>
          </div>
        </main>
      </div>

      {/* Left Panel — Deep Iris Architectural Showcase */}
      <aside className="hidden lg:flex lg:col-span-5 relative bg-[#4D3C82] text-white flex-col justify-between p-10 xl:p-12 overflow-hidden">
        {/* Subtle Cartesian Grid & Golden-Ratio Arc */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255, 255, 255, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.06) 1px, transparent 1px)',
            backgroundSize: '42px 42px',
          }}
        />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 w-[460px] h-[460px] opacity-20"
          viewBox="0 0 420 420"
          fill="none"
        >
          <circle cx="210" cy="210" r="180" stroke="#8B85C9" strokeWidth="1" />
          <circle cx="210" cy="210" r="110" stroke="#F0B775" strokeWidth="1" strokeDasharray="4 6" />
          <path d="M 30 210 H 390 M 210 30 V 390" stroke="#8B85C9" strokeWidth="0.9" />
        </svg>

        <div className="relative z-10 space-y-2">
          <div className="text-xs font-bold text-[#F0B775]">
            {isEn ? 'Iraqi 6th Preparatory Scientific Math' : 'رياضيات السادس الإعدادي العلمي · العراق'}
          </div>
          <h2 className="font-cairo font-black text-3xl leading-snug text-white">
            {isEn
              ? 'Built for precision, clarity, and exam readiness.'
              : 'مساحة صُمّمت للدقة والوضوح والاستعداد الحقيقي للامتحان.'}
          </h2>
        </div>

        {/* Live KaTeX Mathematical Identity Card */}
        <div className="relative z-10 rounded-2xl bg-[#3A2C66]/90 border border-[#8B85C9]/30 p-6 space-y-4 backdrop-blur-xs">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-[#F0B775]">
              {isEn ? 'Polar Form · De Moivre' : 'الصيغة القطبية · مبرهنة ديموافر'}
            </span>
            <span className="text-[#C7C1E5]">
              {isEn ? 'Chapter 1' : 'الفصل الأول'}
            </span>
          </div>
          <div
            dir="ltr"
            className="py-3 px-2 rounded-xl bg-[#2C2052]/80 border border-white/10 overflow-x-auto miyar-math-card-box [&_.katex]:text-white [&_.katex-display]:text-white"
          >
            <MathMarkdown
              mathOnlyDisplay
              content="z^n = r^n \left(\cos n\theta + i\sin n\theta\right)"
              className="text-white"
            />
          </div>
          <p className="text-xs text-[#DFDAF4] leading-relaxed">
            {isEn
              ? 'Every ministerial formula is isolated strictly left-to-right alongside structured Arabic and English step guidance.'
              : 'كل معادلة وزارية تُعرض معزولة باتجاه رياضي سليم، مدعومة بشرح خطوات وتنبيهات الأخطاء الشائعة.'}
          </p>
        </div>

        {/* Dynamic Gender Theme Preview Cue in Register Mode */}
        <div className="relative z-10">
          <AnimatePresence mode="wait">
            {mode === 'register' ? (
              <motion.div
                key={`theme-${gender || 'none'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="rounded-xl bg-white/10 border border-white/20 px-4 py-3.5 flex items-center gap-3 text-xs"
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/40 ${
                    gender === 'male'
                      ? 'bg-blue-400'
                      : gender === 'female'
                      ? 'bg-pink-400'
                      : 'bg-[#F0B775]'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-medium text-[#F3F1FA]">{themePreviewLabel}</span>
              </motion.div>
            ) : (
              <motion.div
                key="student-reassurance"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#CFC9EB]"
              >
                <span>{isEn ? '6 Chapters' : 'الفصول الستة'}</span>
                <span aria-hidden="true">·</span>
                <span>{isEn ? 'Ministerial Archive' : 'أرشيف وزاري مصنّف'}</span>
                <span aria-hidden="true">·</span>
                <span>{isEn ? 'Socratic AI Tutor' : 'معلم ذكي سقراطي'}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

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
        variant="light"
      />
    </div>
  );
}
