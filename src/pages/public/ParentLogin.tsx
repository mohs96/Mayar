import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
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
  getRememberMePreference,
  saveRememberMePreference,
} from '../../lib/authPersistence';
import { useAuthStore } from '../../store/authStore';
import { formatFirebaseGoogleError, useAuth } from '../../contexts/AuthContext';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { useTranslation } from '../../i18n';
import {
  GoogleIcon,
  PasswordResetModal,
  PortalBrandMark,
  formatFirebaseAuthError,
  getRoleHomePath,
  shouldUseDirectRedirect,
} from '../../components/auth/authPortalHelpers';

export function ParentLogin() {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [fullName, setFullName] = useState('');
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

  // Auto-redirect only confirmed parents straight into the Parent Portal
  React.useEffect(() => {
    if (isAuthenticated && user?.role === 'parent') {
      navigate('/parent', { replace: true });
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
      await applyAuthPersistence(auth, rememberMe);
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (fullName.trim() && cred.user) {
        await updateProfile(cred.user, { displayName: fullName.trim() });
      }
      const ok = await refreshUser();
      if (ok) {
        setSuccessMessage(
          isEn
            ? 'Your account has been created successfully.'
            : 'تم إنشاء حسابك بنجاح.'
        );
      } else {
        syncAuthErrorAfterRefresh(ok);
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'register', t).message);
    } finally {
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
      setSuccessMessage('');
      setIsCredentialError(false);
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

  const wrongPortalRole =
    isAuthenticated && user && user.role !== 'parent' ? user.role : null;

  const parentSteps = isEn
    ? [
        { num: '1', title: 'Sign in as a parent', desc: 'Use your personal email or Google account.' },
        {
          num: '2',
          title: "Enter your child's invite code",
          desc: 'Request the private MYR invite code directly from their student account.',
        },
        {
          num: '3',
          title: 'Track consistency & early alerts',
          desc: 'Review weekly study rhythm, chapter mastery, and printable reports.',
        },
      ]
    : [
        { num: '1', title: 'سجّل دخولك كولي أمر', desc: 'باستخدام بريدك الشخصي أو حساب Google.' },
        {
          num: '2',
          title: 'أدخل كود الدعوة من حساب ابنك/ابنتك',
          desc: 'ربط آمن وموافقة مباشرة تحفظ خصوصية الطالب.',
        },
        {
          num: '3',
          title: 'تابع الالتزام والدرجات والتنبيهات',
          desc: 'قراءة هادئة للتقدم وتقارير مرتّبة وقابلة للطباعة.',
        },
      ];

  return (
    <div className="min-h-screen bg-[#F8F7FC] text-[#1E1B3A] grid grid-cols-1 lg:grid-cols-12 overflow-x-clip">
      {/* Right Panel (RTL Start) — Calm Parent Auth Form */}
      <div className="lg:col-span-7 flex flex-col justify-between min-h-screen">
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

        <main className="flex-1 flex items-center justify-center px-5 sm:px-8 py-6">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#4D3C82]">
                {isEn ? 'Parent Portal · Miyar' : 'بوابة ولي الأمر · مِعيار'}
              </p>
              <h1 className="font-cairo font-black text-2xl sm:text-3xl text-[#1E1B3A] leading-snug">
                {mode === 'signin'
                  ? isEn
                    ? 'Calm, trusted family follow-up'
                    : 'متابعة أسرية هادئة وموثوقة'
                  : isEn
                  ? 'Create a parent account'
                  : 'إنشاء حساب ولي أمر'}
              </h1>
              <p className="text-sm text-[#5E597D]">
                {isEn
                  ? 'Follow study consistency, chapter mastery, and early exam alerts with student consent.'
                  : 'اطلع على انتظام الدراسة ومستوى الإتقان والتنبيهات المبكرة بموافقة الطالب.'}
              </p>
            </div>

            {/* Polite Role Notice if a Student or Non-Parent Signs In Here */}
            {wrongPortalRole && (
              <div className="rounded-2xl bg-[#FDF5EA] border border-[#F0B775] p-4 space-y-3 text-xs text-[#4A2D08]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#B46914] shrink-0 mt-0.5" />
                  <div className="space-y-1 leading-relaxed">
                    <div className="font-bold text-[#5B3507]">
                      {wrongPortalRole === 'student'
                        ? isEn
                          ? 'This account is registered as a student.'
                          : 'هذا الحساب مسجّل كحساب طالب.'
                        : isEn
                        ? 'This account is linked to another role.'
                        : 'هذا الحساب مسجّل بصلاحية مختلفة عن ولي الأمر.'}
                    </div>
                    <p>
                      {wrongPortalRole === 'student'
                        ? isEn
                          ? 'You entered the Parent Portal. Head straight to your Student Workspace or sign out to use a parent account.'
                          : 'لقد دخلت عبر بوابة ولي الأمر. يمكنك الانتقال مباشرةً إلى مساحة الطالب أو تسجيل الخروج للدخول بحساب ولي أمر.'
                        : isEn
                        ? 'You can continue directly to your assigned workspace or sign out below.'
                        : 'يمكنك الانتقال مباشرةً إلى مساحتك المخصّصة أو تسجيل الخروج للتبديل.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    to={getRoleHomePath(wrongPortalRole)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-4 py-2 font-bold transition-colors"
                  >
                    <span>
                      {wrongPortalRole === 'student'
                        ? isEn
                          ? 'Go to Student Workspace'
                          : 'الانتقال إلى مساحة الطالب'
                        : isEn
                        ? 'Go to your workspace'
                        : 'الانتقال إلى مساحتك'}
                    </span>
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOutReset}
                    disabled={isLoading}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#E5C193] text-[#4A2D08] hover:bg-[#FBF2E4] px-3.5 py-2 font-bold transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('common.logout')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Mode Switch */}
            <div className="flex bg-[#EFEBF7] p-1 rounded-xl border border-[#DFD9F0]" role="tablist">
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
                {isEn ? 'Create Parent Account' : 'إنشاء حساب ولي أمر'}
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-[#DDD9EE] p-5 sm:p-6 shadow-[0_14px_38px_-24px_rgba(77,60,130,0.16)] space-y-4">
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
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4D3C82] bg-white px-3 py-1.5 rounded-lg border border-rose-200 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t('common.retry')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={handleSignOutReset}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4E4A6E] bg-white px-3 py-1.5 rounded-lg border border-[#DDD9EE] cursor-pointer"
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
                        {isEn ? 'Create account' : 'إنشاء حساب'}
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
                  <Input
                    label={isEn ? 'Parent Full Name' : 'الاسم الكامل لولي الأمر'}
                    type="text"
                    placeholder={isEn ? 'e.g. Tariq Al-Obaidi' : 'مثال: طارق العبيدي'}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="h-12 text-base sm:text-sm"
                    required
                  />
                )}

                <Input
                  label={t('auth.email')}
                  type="email"
                  placeholder="parent@example.com"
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
                      <span>{isEn ? 'Create Parent Account' : 'إنشاء حساب ولي أمر'}</span>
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

            <div className="flex items-center justify-between gap-4 pt-1 text-xs">
              <Link
                to="/login"
                className="font-bold text-[#4D3C82] hover:underline inline-flex items-center gap-1.5"
              >
                <span>{isEn ? 'Student Login Portal' : 'العودة إلى دخول الطالب'}</span>
                <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
              </Link>
              <Link to="/privacy" className="text-[#6B668A] hover:text-[#1E1B3A] transition-colors">
                {t('auth.privacyPolicyLink')}
              </Link>
            </div>
          </div>
        </main>
      </div>

      {/* Left Panel — Calm 3-Step Parent Experience Roadmap */}
      <aside className="hidden lg:flex lg:col-span-5 relative bg-[#EFEBF8] border-s border-[#DDD9EE] flex-col justify-between p-10 xl:p-12 overflow-hidden">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-[420px] h-[420px] opacity-30"
          viewBox="0 0 400 400"
          fill="none"
        >
          <circle cx="200" cy="200" r="165" stroke="#8B85C9" strokeWidth="1" />
          <circle cx="200" cy="200" r="105" stroke="#4D3C82" strokeWidth="0.8" strokeDasharray="4 6" />
        </svg>

        <div className="relative z-10 space-y-2.5">
          <div className="text-xs font-bold text-[#4D3C82]">
            {isEn ? 'How family linking works' : 'كيف تعمل المتابعة الأسرية؟'}
          </div>
          <h2 className="font-cairo font-black text-3xl text-[#1E1B3A] leading-snug">
            {isEn
              ? 'Three simple steps to stay informed with trust.'
              : 'ثلاث خطوات واضحة للاطمئنان على المسار الدراسي.'}
          </h2>
        </div>

        <ol className="relative z-10 space-y-5">
          {parentSteps.map((step) => (
            <li
              key={step.num}
              className="rounded-2xl bg-white/85 border border-[#DCD6EE] p-5 flex items-start gap-4"
            >
              <span className="w-9 h-9 rounded-xl bg-[#4D3C82] text-[#F0B775] font-cairo font-black text-base flex items-center justify-center shrink-0 tabular-nums">
                {step.num}
              </span>
              <div className="space-y-1">
                <h3 className="font-cairo font-bold text-base text-[#1E1B3A]">{step.title}</h3>
                <p className="text-xs text-[#5E597D] leading-relaxed">{step.desc}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="relative z-10 flex items-center gap-2.5 text-xs text-[#4E4A6E]">
          <ShieldCheck className="w-4 h-4 text-[#4D3C82] shrink-0" />
          <span>
            {isEn
              ? 'Student consent is required before any progress data is shared.'
              : 'لا تتم مشاركة أي بيانات تقدم إلا بموافقة الطالب الصريحة عبر كود الدعوة.'}
          </span>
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
