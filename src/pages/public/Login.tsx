import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { LogIn, UserPlus, KeyRound, AlertCircle, CheckCircle2, RefreshCw, LogOut } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  sendPasswordResetEmail,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  GoogleAuthProvider,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from 'firebase/auth';
import { auth } from '../../firebase/config';
import { useAuthStore } from '../../store/authStore';
import {
  PENDING_GENDER_STORAGE_KEY,
  applyStudentGenderTheme,
  formatFirebaseGoogleError,
  useAuth,
} from '../../contexts/AuthContext';
import { StudentGender } from '../../types';

function shouldUseDirectRedirect(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  // Never force top-level redirect inside an embedded iframe (e.g., preview environment)
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|Bytedance|Twitter|WhatsApp|Telegram|;\s*wv\)/i.test(ua);
}

export function Login() {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  
  // Form states
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<StudentGender | ''>('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  
  // Status states
  const [error, setError] = useState('');
  const [isCredentialError, setIsCredentialError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  
  // Password reset state
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetSuccess, setResetSuccess] = useState('');
  const [resetError, setResetError] = useState('');

  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const { user, isAuthenticated, authError, setAuthError, logout } = useAuthStore();

  React.useEffect(() => {
    if (isAuthenticated && user) {
      if (user.role === 'student') {
        navigate('/student', { replace: true });
      } else if (user.role === 'parent') {
        navigate('/parent', { replace: true });
      } else if (user.role === 'supervisor') {
        navigate('/supervisor', { replace: true });
      } else {
        navigate('/admin', { replace: true });
      }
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
    setError(
      state.authError || 'تعذر التحقق من الجلسة مع الخادم. يرجى المحاولة مجدداً.'
    );
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setIsCredentialError(false);
    setAuthError(null);
    setIsLoading(true);

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      await signInWithEmailAndPassword(auth, email.trim(), password);
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } catch (err: any) {
      console.warn('Firebase Auth sign-in error:', err.code || err.message);
      const code = err.code || '';
      
      if (code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
        setIsCredentialError(true);
        setError('بيانات الدخول غير مسجلة أو كلمة المرور غير صحيحة.');
      } else if (code === 'auth/wrong-password') {
        setError('كلمة المرور غير صحيحة. يمكنك النقر على "نسيت كلمة المرور" لاستعادتها.');
      } else if (code === 'auth/too-many-requests') {
        setError('تم حظر المحاولات مؤقتاً لكثرة المحاولات غير الناجحة. يرجى الانتظار قليلاً أو استعادة كلمة المرور.');
      } else if (code === 'auth/invalid-email') {
        setError('صيغة البريد الإلكتروني غير صالحة.');
      } else {
        setError(err.message || 'فشل تسجيل الدخول. يرجى التأكد من البيانات والمحاولة مجدداً.');
      }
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
      setError('يرجى تحديد الجنس (طالب / طالبة) لتخصيص ألوان وأسلوب المنصة.');
      return;
    }

    if (password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    if (password.length < 6) {
      setError('يجب أن تتكون كلمة المرور من 6 خانات أو أحرف على الأقل.');
      return;
    }

    setIsLoading(true);

    try {
      window.sessionStorage.setItem(PENDING_GENDER_STORAGE_KEY, gender);
      applyStudentGenderTheme('student', gender);
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (fullName.trim() && userCredential.user) {
        await updateProfile(userCredential.user, {
          displayName: fullName.trim()
        });
      }
      const ok = await refreshUser();
      if (ok) {
        setSuccessMessage('تم إنشاء الحساب بنجاح! جاري توجيهك...');
      } else {
        syncAuthErrorAfterRefresh(ok);
      }
    } catch (err: any) {
      console.warn('Firebase Auth sign-up error:', err.code || err.message);
      const code = err.code || '';
      
      if (code === 'auth/email-already-in-use') {
        setError('هذا البريد الإلكتروني مسجل بالفعل. يرجى التبديل لتسجيل الدخول أو استعادة كلمة المرور.');
      } else if (code === 'auth/weak-password') {
        setError('كلمة المرور ضعيفة. يرجى اختيار كلمة مرور أقوى.');
      } else if (code === 'auth/invalid-email') {
        setError('صيغة البريد الإلكتروني غير صالحة.');
      } else {
        setError(err.message || 'حدث خطأ أثناء إنشاء الحساب. يرجى المحاولة مرة أخرى.');
      }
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
      await signOut(auth);
    } catch {
      // Proceed to clear local UI state even if remote sign-out fails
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
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);

      if (shouldUseDirectRedirect()) {
        await signInWithRedirect(auth, provider);
        return;
      }

      await signInWithPopup(auth, provider);
      const ok = await refreshUser();
      syncAuthErrorAfterRefresh(ok);
    } catch (err: any) {
      const code = String(err?.code || '');
      console.warn('Google Sign-in error:', code || err?.message);

      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: any) {
          console.warn('Google Sign-in redirect fallback error:', redirectErr?.code || redirectErr?.message);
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
      setResetError('يرجى كتابة البريد الإلكتروني أولاً.');
      return;
    }

    setIsResetting(true);
    setResetError('');
    setResetSuccess('');

    try {
      await sendPasswordResetEmail(auth, resetEmail.trim());
      setResetSuccess(`تم إرسال رابط إعادة تعيين كلمة المرور إلى ${resetEmail.trim()} بنجاح. تفقد صندوق الوارد والبريد غير الهام.`);
    } catch (err: any) {
      console.warn('Password reset error:', err.code || err.message);
      if (err.code === 'auth/user-not-found') {
        setResetError('لم يتم العثور على حساب مسجل بهذا البريد.');
      } else {
        setResetError('تعذر إرسال الرابط. تأكد من صحة البريد الإلكتروني.');
      }
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-xl border-slate-200 bg-white">
        <CardHeader className="text-center pb-2">
          <div className="w-16 h-16 bg-primary-50 text-primary-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-sm">
            {mode === 'signin' ? <LogIn className="w-8 h-8" /> : <UserPlus className="w-8 h-8" />}
          </div>
          <CardTitle className="text-2xl font-black font-cairo text-slate-900">
            {mode === 'signin' ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}
          </CardTitle>
          <CardDescription className="text-sm mt-1 text-slate-600">
            {mode === 'signin' ? 'مرحباً بك مجدداً في منصة مِعيار للرياضيات' : 'سجل حسابك للوصول إلى المنهج وبنك الأسئلة والامتحانات'}
          </CardDescription>

          {/* Mode Switch Tabs */}
          <div className="flex bg-slate-100 p-1 rounded-xl mt-4 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError('');
                setIsCredentialError(false);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                mode === 'signin'
                  ? 'bg-white text-primary-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setIsCredentialError(false);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                mode === 'register'
                  ? 'bg-white text-primary-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              إنشاء حساب جديد
            </button>
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          {/* Status Messages */}
          {error && (
            <div className="p-3.5 bg-red-50 text-red-700 text-xs rounded-xl border border-red-200 mb-4 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="flex-1 font-medium">{error}</div>
              </div>
              
              {/* Recovery actions when Firebase user is signed in but backend verification failed */}
              {Boolean(auth.currentUser) && !isAuthenticated && (
                <div className="pt-2.5 border-t border-red-200/60 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleRetryVerification}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-700 hover:bg-primary-50 bg-white px-3 py-1.5 rounded-lg border border-red-200 shadow-xs disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleSignOutReset}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-xs disabled:opacity-60"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>
              )}

              {/* Switch to registration prompt for invalid-credential */}
              {isCredentialError && mode === 'signin' && (
                <div className="pt-2.5 border-t border-red-200/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-red-600 font-medium">ليس لديك حساب مسجل بعد؟</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setIsCredentialError(false);
                    }}
                    className="text-xs font-bold text-primary-700 hover:underline bg-white px-2.5 py-1 rounded border border-red-200 shadow-xs"
                  >
                    إنشاء حساب جديد
                  </button>
                </div>
              )}
            </div>
          )}

          {successMessage && (
            <div className="p-3.5 bg-emerald-50 text-emerald-800 text-xs rounded-xl border border-emerald-200 mb-4 flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Form */}
          <form className="space-y-3.5" onSubmit={mode === 'signin' ? handleLogin : handleRegister}>
            {mode === 'register' && (
              <>
                <Input 
                  label="الاسم الكامل" 
                  type="text"
                  placeholder="مثال: علي محمد حسن" 
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="h-12 text-base sm:text-sm"
                  required
                />

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5">
                    تحديد الجنس لتخصيص المنصة *
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setGender('male');
                        applyStudentGenderTheme('student', 'male');
                      }}
                      className={`min-h-[46px] px-3 py-2 rounded-xl border-2 text-xs font-bold transition-all ${
                        gender === 'male'
                          ? 'border-blue-700 bg-blue-50 text-blue-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      طالب (ذكر)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGender('female');
                        applyStudentGenderTheme('student', 'female');
                      }}
                      className={`min-h-[46px] px-3 py-2 rounded-xl border-2 text-xs font-bold transition-all ${
                        gender === 'female'
                          ? 'border-pink-700 bg-pink-50 text-pink-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      طالبة (أنثى)
                    </button>
                  </div>
                </div>
              </>
            )}

            <Input 
              label="البريد الإلكتروني" 
              type="email"
              placeholder="example@gmail.com" 
              dir="ltr"
              className="h-12 text-left font-sans text-base sm:text-sm"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <Input 
              label="كلمة المرور" 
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
                label="تأكيد كلمة المرور" 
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
                <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                  />
                  تذكرني
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setShowResetModal(true);
                  }}
                  className="text-primary-600 hover:underline font-bold"
                >
                  نسيت كلمة المرور؟
                </button>
              </div>
            )}

            <Button className="w-full mt-2 gap-2 text-sm h-11 font-bold shadow-sm" disabled={isLoading}>
              {isLoading ? (
                'جاري المعالجة...'
              ) : mode === 'signin' ? (
                <>
                  <span>دخول المنصة</span>
                  <LogIn className="w-4 h-4 ml-1" />
                </>
              ) : (
                <>
                  <span>إنشاء الحساب ودخول المنصة</span>
                  <UserPlus className="w-4 h-4 ml-1" />
                </>
              )}
            </Button>
          </form>

          {/* Social / Google Sign-In Divider */}
          <div className="relative my-5 text-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <span className="relative bg-white px-3 text-xs text-slate-400 font-medium">أو المتابعة السريعة عبر</span>
          </div>

          {/* Google One-Click Button */}
          <Button
            type="button"
            variant="outline"
            onClick={handleGoogleSignIn}
            disabled={isLoading}
            className="w-full h-11 border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-2.5 shadow-xs"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>{mode === 'signin' ? 'الدخول المباشر بحساب Google' : 'التسجيل السريع بحساب Google'}</span>
          </Button>

          {/* Student Code Activation Link */}
          <div className="mt-6 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-center space-y-1.5">
            <div className="text-xs font-bold text-slate-800">
              طالب جديد ولديك كود اشتراك خاص بك؟
            </div>
            <p className="text-[11px] text-slate-500">
              سجّل بياناتك الكاملة (الاسم، المحافظة، المدرسة) وفعّل اشتراكك مباشرة عبر الكود
            </p>
            <Link
              to="/activate"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-black text-primary-700 hover:underline pt-0.5"
            >
              <span>الانتقال إلى تفعيل الكود والتسجيل الكامل</span>
            </Link>
          </div>

          <div className="mt-4 text-center text-[11px] text-slate-500">
            باستخدامك للمنصة فإنك تلتزم بأحكام{' '}
            <Link to="/privacy" className="text-primary-700 hover:underline font-bold">
              سياسة الخصوصية وحماية البيانات
            </Link>
            .
          </div>
        </CardContent>
      </Card>

      {/* Password Reset Modal */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <Card className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border-slate-200">
            <CardHeader className="pb-2">
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center mx-auto mb-2">
                <KeyRound className="w-6 h-6" />
              </div>
              <CardTitle className="text-center text-lg font-bold font-cairo">استعادة كلمة المرور</CardTitle>
              <CardDescription className="text-center text-xs">
                أدخل بريدك الإلكتروني المسجل وسنرسل لك رابطاً لإعادة تعيين كلمة المرور
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-2">
              {resetError && (
                <div className="p-2.5 bg-red-50 text-red-700 text-xs rounded-lg border border-red-200">
                  {resetError}
                </div>
              )}

              {resetSuccess && (
                <div className="p-2.5 bg-emerald-50 text-emerald-800 text-xs rounded-lg border border-emerald-200">
                  {resetSuccess}
                </div>
              )}

              <form onSubmit={handlePasswordReset} className="space-y-3">
                <Input
                  label="البريد الإلكتروني"
                  type="email"
                  placeholder="name@example.com"
                  dir="ltr"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                />

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowResetModal(false);
                      setResetError('');
                      setResetSuccess('');
                    }}
                    className="flex-1 text-xs"
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="submit"
                    disabled={isResetting}
                    className="flex-1 text-xs bg-primary-600 hover:bg-primary-700 text-white font-bold"
                  >
                    {isResetting ? 'جاري الإرسال...' : 'إرسال الرابط'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
