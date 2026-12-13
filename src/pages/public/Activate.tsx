import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../../firebase/config';
import {
  normalizeArabicDigits,
  normalizeStudentCodeInput,
  studentService,
} from '../../services/studentService';
import { applyStudentGenderTheme, useAuth } from '../../contexts/AuthContext';
import { useAuthStore } from '../../store/authStore';
import { IRAQ_GOVERNORATES, SCIENTIFIC_BRANCH_OPTIONS } from '../../lib/iraqGovernorates';
import { formatSafeDate } from '../../lib/dateUtils';
import { StudentGender } from '../../types';
import { Button, cn } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  School,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';

export function Activate() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const { user: storeUser, logout } = useAuthStore();

  const redirectReason = (location.state as any)?.reason as
    | 'activation_required'
    | 'suspended'
    | 'expired'
    | undefined;

  const initialQueryCode = normalizeStudentCodeInput(searchParams.get('code') || '');
  const autoCheckedRef = useRef(false);

  // Step 1: Code Validation
  const [code, setCode] = useState(initialQueryCode);
  const [isCheckingCode, setIsCheckingCode] = useState(false);
  const [verifiedCode, setVerifiedCode] = useState<string | null>(null);
  const [verifiedAcademicYear, setVerifiedAcademicYear] = useState('');
  const [verifiedBatchId, setVerifiedBatchId] = useState('');
  const [verifiedExpiresAt, setVerifiedExpiresAt] = useState('');
  const [verifiedGroupId, setVerifiedGroupId] = useState('');
  const [verifiedGroupName, setVerifiedGroupName] = useState('');
  const [preassignedMaskedPhone, setPreassignedMaskedPhone] = useState('');
  const [hasPreassignedRoster, setHasPreassignedRoster] = useState(false);

  // Step 2: Complete Student Profile Fields (including Gender)
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<StudentGender | ''>('');
  const [governorate, setGovernorate] = useState('');
  const [school, setSchool] = useState('');
  const [branch, setBranch] = useState('scientific');
  const [grade] = useState('السادس الإعدادي العلمي');
  const [section, setSection] = useState('');
  const [phone, setPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studyGoal, setStudyGoal] = useState('');

  // Step 3: Account Authentication (if not already logged in)
  const [authTab, setAuthTab] = useState<'new_account' | 'existing_account'>('new_account');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Preview theme colors immediately as the student chooses male / female on this screen
  useEffect(() => {
    if (gender === 'male' || gender === 'female') {
      applyStudentGenderTheme('student', gender);
    }
  }, [gender]);

  // Sync display name / email / gender from signed-in Firebase user if available
  useEffect(() => {
    const current = auth.currentUser;
    if (current) {
      if (!fullName && (storeUser?.fullName || current.displayName)) {
        setFullName(storeUser?.fullName || current.displayName || '');
      }
      if (!gender && (storeUser?.gender === 'male' || storeUser?.gender === 'female')) {
        setGender(storeUser.gender);
      }
      if (!email && current.email) {
        setEmail(current.email);
      }
      if (!governorate && storeUser?.governorate) {
        setGovernorate(storeUser.governorate);
      }
      if (!school && storeUser?.school) {
        setSchool(storeUser.school);
      }
      if (!phone && storeUser?.phone) {
        setPhone(storeUser.phone);
      }
    }
  }, [storeUser]);

  const runCodeVerification = async (rawInput: string) => {
    setError('');
    setSuccessMsg('');
    const clean = normalizeStudentCodeInput(rawInput);
    if (!clean) {
      setError('يرجى إدخال كود التفعيل أولاً.');
      return;
    }

    setIsCheckingCode(true);
    try {
      const check = await studentService.checkActivationCode(clean);
      if (!check.valid) {
        setVerifiedCode(null);
        setError(check.error || 'هذا الكود غير صالح أو مستخدم مسبقاً.');
        return;
      }

      setVerifiedCode(check.code || clean);
      setVerifiedAcademicYear(check.academicYear || '');
      setVerifiedBatchId(check.batchId || '');
      setVerifiedExpiresAt(check.expiresAt || '');

      const pre = check.preassigned;
      setVerifiedGroupId(pre?.groupId || '');
      setVerifiedGroupName(pre?.groupName || '');
      setPreassignedMaskedPhone(pre?.maskedPhone || '');

      if (pre && (pre.fullName || pre.governorate || pre.school || pre.phone || pre.maskedPhone || pre.groupId || pre.gender)) {
        setHasPreassignedRoster(Boolean(pre.fullName || pre.governorate || pre.school));
        if (pre.fullName) setFullName(pre.fullName);
        if (pre.gender) setGender(pre.gender);
        if (pre.governorate) setGovernorate(pre.governorate);
        if (pre.school) setSchool(pre.school);
        if (pre.phone) setPhone(normalizeArabicDigits(pre.phone));
        if (pre.branch) setBranch(pre.branch);
      } else {
        setHasPreassignedRoster(false);
        setPreassignedMaskedPhone('');
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر التحقق من الكود.');
    } finally {
      setIsCheckingCode(false);
    }
  };

  // Auto-verify `?code=` query parameter on initial visit
  useEffect(() => {
    if (initialQueryCode && !autoCheckedRef.current) {
      autoCheckedRef.current = true;
      void runCodeVerification(initialQueryCode);
    }
  }, [initialQueryCode]);

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    await runCodeVerification(code);
  };

  const handleSwitchAccount = async () => {
    try {
      await signOut(auth);
      logout();
      setEmail('');
      setPassword('');
    } catch {
      // ignore
    }
  };

  const completeActivationOnServer = async (currentCode: string) => {
    const finalGender: StudentGender = gender === 'female' ? 'female' : 'male';
    await studentService.activateCode({
      code: currentCode,
      fullName: fullName.trim(),
      gender: finalGender,
      governorate: governorate.trim(),
      school: school.trim(),
      phone: phone.trim() ? normalizeArabicDigits(phone.trim()) : undefined,
      parentPhone: parentPhone.trim() ? normalizeArabicDigits(parentPhone.trim()) : undefined,
      branch,
      grade,
      section: section.trim() || undefined,
      studyGoal: studyGoal.trim() || undefined,
      academicYear: verifiedAcademicYear || undefined,
      groupId: verifiedGroupId || undefined,
    });

    if (auth.currentUser) {
      await auth.currentUser.getIdToken(true);
    }
    await refreshUser();
    setSuccessMsg(
      finalGender === 'female'
        ? 'تم تفعيل اشتراككِ وتجهيز منصتكِ الشخصية بنجاح!'
        : 'تم تفعيل اشتراكك وتجهيز منصتك الشخصية بنجاح!'
    );
    setTimeout(() => {
      navigate('/student', { replace: true });
    }, 850);
  };

  const validateProfileFields = (): boolean => {
    if (!verifiedCode) {
      setError('يرجى التحقق من كود التفعيل أولاً.');
      return false;
    }
    if (gender !== 'male' && gender !== 'female') {
      setError('يرجى اختيار الجنس (طالب / طالبة) لتخصيص ألوان وأسلوب المنصة.');
      return false;
    }
    if (fullName.trim().length < 3) {
      setError('يرجى إدخال الاسم الكامل (الاسم الثلاثي أو الرباعي).');
      return false;
    }
    if (!governorate.trim()) {
      setError('يرجى اختيار المحافظة.');
      return false;
    }
    if (school.trim().length < 2) {
      setError('يرجى إدخال اسم المدرسة.');
      return false;
    }
    const normalizedPhone = normalizeArabicDigits(phone).replace(/[\s()-]/g, '');
    if (normalizedPhone && !/^(07\d{9}|\+?9647\d{9})$/.test(normalizedPhone)) {
      setError('صيغة رقم الهاتف غير صحيحة (مثال عراقي صحيح: 07701234567).');
      return false;
    }
    return true;
  };

  const handleSubmitFullRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validateProfileFields() || !verifiedCode) return;

    setIsSubmitting(true);
    try {
      let currentUser = auth.currentUser;

      if (!currentUser) {
        if (!email.trim() || password.length < 6) {
          setError('يرجى إدخال البريد الإلكتروني وكلمة مرور (6 أحرف فأكثر) أو استخدام التسجيل السريع عبر Google.');
          setIsSubmitting(false);
          return;
        }

        if (authTab === 'new_account') {
          const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
          currentUser = cred.user;
          await updateProfile(currentUser, { displayName: fullName.trim() });
        } else {
          const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
          currentUser = cred.user;
        }
      }

      await completeActivationOnServer(verifiedCode);
    } catch (err: any) {
      const fbCode = err?.code || '';
      if (fbCode === 'auth/email-already-in-use') {
        setError('هذا البريد الإلكتروني مسجل مسبقاً. بدّل إلى تبويب "لدي حساب بالفعل" ثم أدخل كلمة المرور.');
      } else if (fbCode === 'auth/invalid-credential' || fbCode === 'auth/wrong-password') {
        setError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else if (fbCode === 'auth/invalid-email') {
        setError('صيغة البريد الإلكتروني غير صالحة.');
      } else {
        setError(err?.message || 'تعذر إتمام التسجيل وتفعيل الكود.');
      }
      setIsSubmitting(false);
    }
  };

  const handleGoogleAndActivate = async () => {
    setError('');
    if (!validateProfileFields() || !verifiedCode) return;

    setIsSubmitting(true);
    try {
      if (!auth.currentUser) {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
      }
      await completeActivationOnServer(verifiedCode);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        setError('تم إغلاق نافذة Google قبل إتمام التسجيل.');
      } else if (err?.code === 'auth/popup-blocked') {
        setError('قام المتصفح بحظر النافذة المنبثقة. يرجى السماح بها أو استخدام البريد الإلكتروني أدناه.');
      } else {
        setError(err?.message || 'تعذر التسجيل عبر Google وإتمام التفعيل.');
      }
      setIsSubmitting(false);
    }
  };

  const signedInEmail = auth.currentUser?.email;
  const isAlreadyActiveStudent =
    storeUser?.role === 'student' && (storeUser as any)?.isActive === true;
  const isPendingStudent =
    storeUser?.role === 'student' && (storeUser as any)?.isActive !== true;

  return (
    <div
      className={cn(
        'min-h-screen font-tajawal py-5 sm:py-8 px-3.5 sm:px-4 transition-colors duration-300',
        gender === 'female' ? 'bg-[#fdf7fa]' : 'bg-[#F7F8FA]'
      )}
    >
      <div className="max-w-3xl mx-auto">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 min-h-[44px] px-2 text-slate-600 hover:text-slate-950 font-bold text-sm transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
            الرئيسية
          </Link>

          <div className="flex items-center gap-2.5">
            {signedInEmail && (
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                تبديل الحساب
              </button>
            )}
            <span className="text-xl font-black font-cairo text-primary-700 whitespace-nowrap shrink-0">
              مِعيار
            </span>
          </div>
        </div>

        {/* Header */}
        <div className="mb-6 space-y-1.5">
          <h1 className="text-2xl sm:text-4xl font-black font-cairo text-slate-950 tracking-tight leading-snug">
            تفعيل كود الاشتراك والتسجيل
          </h1>
          <p className="text-slate-600 text-sm sm:text-base max-w-2xl leading-relaxed">
            أدخل كود الطالب الخاص بك، ثم أكمل بياناتك وحدّد جنس الطالب لتخصيص ألوان المنصة وأسلوبها التفاعلي لك.
          </p>
        </div>

        {/* Pending / Suspended / Expired Notice */}
        {(isPendingStudent || redirectReason) && !isAlreadyActiveStudent && !successMsg && (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm font-semibold flex items-start gap-2.5">
            <KeyRound className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              {redirectReason === 'suspended'
                ? 'تم تعليق الاشتراك السابق مؤقتاً. يمكنك تفعيل كود اشتراك جديد أدناه أو التواصل مع الإدارة.'
                : redirectReason === 'expired'
                  ? 'انتهت صلاحية الاشتراك السابق. أدخل كود تجديد للمتابعة.'
                  : 'حسابك بانتظار التفعيل — أدخل كود الاشتراك الخاص بك أدناه لفتح جميع الدروس والامتحانات والمعلم الذكي فوراً.'}
            </div>
          </div>
        )}

        {isAlreadyActiveStudent && !successMsg && (
          <div className="mb-5 p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-slate-800">
              حسابك مفعّل حالياً بالكود{' '}
              <span className="font-mono font-bold text-slate-950" dir="ltr">
                {(storeUser as any)?.studentCode}
              </span>
              . يمكنك الانتقال إلى لوحتك مباشرة أو تفعيل كود جديد.
            </div>
            <Link to="/student" className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white whitespace-nowrap shrink-0">
                دخول لوحة الطالب
              </Button>
            </Link>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          {/* Step Progress Strip */}
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70 text-xs sm:text-sm font-bold">
            <div
              className={cn(
                'p-3.5 sm:p-4 flex items-center gap-2 border-b-2 transition-colors',
                !verifiedCode ? 'border-primary-600 text-slate-950 bg-white' : 'border-emerald-600 text-emerald-800'
              )}
            >
              <span
                className={cn(
                  'w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono shrink-0',
                  verifiedCode ? 'bg-emerald-600 text-white' : 'bg-primary-600 text-white'
                )}
              >
                {verifiedCode ? '✓' : '1'}
              </span>
              <span>التحقق من الكود</span>
            </div>
            <div
              className={cn(
                'p-3.5 sm:p-4 flex items-center gap-2 border-b-2 transition-colors',
                verifiedCode ? 'border-primary-600 text-slate-950 bg-white' : 'border-transparent text-slate-400'
              )}
            >
              <span
                className={cn(
                  'w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono shrink-0',
                  verifiedCode ? 'bg-primary-600 text-white' : 'bg-slate-200 text-slate-500'
                )}
              >
                2
              </span>
              <span>بياناتك والتفعيل</span>
            </div>
          </div>

          <div className="p-4 sm:p-8 space-y-6">
            {error && (
              <div className="p-3.5 sm:p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm font-bold flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-bold flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Step 1 Form */}
            {!verifiedCode ? (
              <form onSubmit={handleVerifyCode} className="space-y-5">
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-2">
                    كود التفعيل الخاص بك
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3.5 pointer-events-none text-slate-400">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(normalizeArabicDigits(e.target.value).toUpperCase())}
                      placeholder="MYR-27-XXXX-XXXX"
                      className="w-full h-14 pr-11 pl-4 rounded-xl border border-slate-300 focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 outline-none text-center font-mono text-base sm:text-xl font-bold tracking-wider uppercase transition-all bg-slate-50/40"
                      dir="ltr"
                      autoFocus
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    أدخل الكود كما وصلك من الإدارة أو المعهد (يتم تحويل الأرقام العربية تلقائياً).
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={isCheckingCode || !code.trim()}
                  className="w-full min-h-[48px] text-base font-bold bg-primary-600 hover:bg-primary-700 text-white gap-2"
                >
                  {isCheckingCode ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      جاري التحقق من صلاحية الكود...
                    </>
                  ) : (
                    <>
                      <span>تحقق من الكود والمتابعة</span>
                      <ArrowLeft className="w-4 h-4" />
                    </>
                  )}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleSubmitFullRegistration} className="space-y-6">
                {/* Verified Code Summary Bar */}
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-emerald-800">الكود جاهز للتفعيل</div>
                      <div className="font-mono font-black text-slate-900 text-sm sm:text-base tracking-wider" dir="ltr">
                        {verifiedCode}
                      </div>
                      {(verifiedAcademicYear || verifiedGroupName || verifiedExpiresAt) && (
                        <div className="text-[11px] sm:text-xs text-emerald-900 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {verifiedAcademicYear && <span>السنة: {verifiedAcademicYear}</span>}
                          {verifiedGroupName && <span>· المجموعة: {verifiedGroupName}</span>}
                          {verifiedExpiresAt && (
                            <span>· صالح حتى: {formatSafeDate(verifiedExpiresAt, 'ar-IQ', '')}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setVerifiedCode(null);
                      setHasPreassignedRoster(false);
                      setVerifiedGroupId('');
                      setVerifiedGroupName('');
                      setPreassignedMaskedPhone('');
                      setError('');
                    }}
                    className="min-h-[40px] px-2 text-xs font-bold text-slate-700 hover:text-slate-950 underline whitespace-nowrap shrink-0"
                  >
                    تغيير الكود
                  </button>
                </div>

                {hasPreassignedRoster && (
                  <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs font-medium text-sky-950">
                    تم التعرف على بياناتك المرتبطة بهذا الكود وتعبئتها تلقائياً. راجعها وحدّد الجنس لإكمال التفعيل.
                  </div>
                )}

                {/* Gender Selector - First-time Personalization */}
                <div className="space-y-2.5">
                  <label className="text-sm font-black font-cairo text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary-600" />
                    اختر نوع الحساب لتخصيص ألوان المنصة وأسلوبها *
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setGender('male')}
                      className={cn(
                        'min-h-[56px] p-3.5 rounded-xl border-2 text-right transition-all flex items-center justify-between gap-2',
                        gender === 'male'
                          ? 'border-blue-700 bg-blue-50 text-blue-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      )}
                    >
                      <div>
                        <div className="font-black font-cairo text-sm sm:text-base">طالب (ذكر)</div>
                        <div className="text-[11px] text-slate-500">واجهة زرقاء وأسلوب خطابي مخصص للطلاب</div>
                      </div>
                      <span
                        className={cn(
                          'w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center',
                          gender === 'male' ? 'border-blue-700 bg-blue-700' : 'border-slate-300'
                        )}
                      >
                        {gender === 'male' && <span className="w-2 h-2 rounded-full bg-white" />}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setGender('female')}
                      className={cn(
                        'min-h-[56px] p-3.5 rounded-xl border-2 text-right transition-all flex items-center justify-between gap-2',
                        gender === 'female'
                          ? 'border-pink-700 bg-pink-50 text-pink-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      )}
                    >
                      <div>
                        <div className="font-black font-cairo text-sm sm:text-base">طالبة (أنثى)</div>
                        <div className="text-[11px] text-slate-500">واجهة وردية راقية وأسلوب خطابي مخصص للطالبات</div>
                      </div>
                      <span
                        className={cn(
                          'w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center',
                          gender === 'female' ? 'border-pink-700 bg-pink-700' : 'border-slate-300'
                        )}
                      >
                        {gender === 'female' && <span className="w-2 h-2 rounded-full bg-white" />}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Complete Student Information */}
                <div className="space-y-4">
                  <h2 className="text-base font-black font-cairo text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
                    <UserCheck className="w-4 h-4 text-primary-600" />
                    البيانات الشخصية والأكاديمية
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <Input
                        label={gender === 'female' ? 'اسم الطالبة الكامل *' : 'اسم الطالب الكامل *'}
                        type="text"
                        placeholder={gender === 'female' ? 'مثال: زهراء علي حسين' : 'مثال: علي حسين عبد الله'}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="h-12 text-base"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-500" />
                        المحافظة *
                      </label>
                      <select
                        value={governorate}
                        onChange={(e) => setGovernorate(e.target.value)}
                        required
                        className="flex h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        <option value="">اختر المحافظة...</option>
                        {IRAQ_GOVERNORATES.map((gov) => (
                          <option key={gov} value={gov}>
                            {gov}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <School className="w-3.5 h-3.5 text-slate-500" />
                        اسم المدرسة *
                      </label>
                      <Input
                        type="text"
                        placeholder="مثال: ثانوية المتميزين / إعدادية بغداد"
                        value={school}
                        onChange={(e) => setSchool(e.target.value)}
                        className="h-12 text-base sm:text-sm"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                        الفرع الدراسي
                      </label>
                      <select
                        value={branch}
                        onChange={(e) => setBranch(e.target.value)}
                        className="flex h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        {SCIENTIFIC_BRANCH_OPTIONS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <Input
                        label="الصف والشعبة"
                        type="text"
                        placeholder="مثال: السادس الإعدادي - شعبة أ"
                        value={section}
                        onChange={(e) => setSection(e.target.value)}
                        className="h-12 text-base sm:text-sm"
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-500" />
                        رقم الهاتف
                      </label>
                      <Input
                        type="tel"
                        dir="ltr"
                        className="h-12 text-left font-mono text-base sm:text-sm"
                        placeholder={preassignedMaskedPhone || '07701234567'}
                        value={phone}
                        onChange={(e) => setPhone(normalizeArabicDigits(e.target.value))}
                      />
                      {preassignedMaskedPhone && !phone && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          الرقم المسجل مسبقاً محجوب للخصوصية (<span className="font-mono" dir="ltr">{preassignedMaskedPhone}</span>). أدخله للتأكيد أو التحديث.
                        </p>
                      )}
                    </div>

                    <div>
                      <Input
                        label="رقم ولي الأمر (اختياري)"
                        type="tel"
                        dir="ltr"
                        className="h-12 text-left font-mono text-base sm:text-sm"
                        placeholder="07801234567"
                        value={parentPhone}
                        onChange={(e) => setParentPhone(normalizeArabicDigits(e.target.value))}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <Input
                        label="الهدف الدراسي (اختياري)"
                        type="text"
                        placeholder="مثال: الحصول على درجة 100 في الرياضيات"
                        value={studyGoal}
                        onChange={(e) => setStudyGoal(e.target.value)}
                        className="h-12 text-base sm:text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Account Connection Step */}
                <div className="border-t border-slate-200 pt-5 space-y-4">
                  {signedInEmail ? (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                      <div className="text-xs sm:text-sm break-all">
                        <span className="text-slate-500">سيتم ربط الكود والبيانات بالحساب: </span>
                        <strong className="font-mono text-slate-900" dir="ltr">
                          {signedInEmail}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-black font-cairo text-slate-900">
                          بيانات الدخول لحسابك بالمنصة
                        </h3>
                        <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs font-bold">
                          <button
                            type="button"
                            onClick={() => setAuthTab('new_account')}
                            className={cn(
                              'min-h-[36px] px-3 py-1 rounded-md transition-all whitespace-nowrap shrink-0',
                              authTab === 'new_account' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500'
                            )}
                          >
                            إنشاء حساب جديد
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuthTab('existing_account')}
                            className={cn(
                              'min-h-[36px] px-3 py-1 rounded-md transition-all whitespace-nowrap shrink-0',
                              authTab === 'existing_account' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500'
                            )}
                          >
                            لدي حساب بالفعل
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Input
                          label="البريد الإلكتروني *"
                          type="email"
                          dir="ltr"
                          className="h-12 text-left text-base sm:text-sm"
                          placeholder="student@gmail.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                        <Input
                          label="كلمة المرور *"
                          type="password"
                          dir="ltr"
                          className="h-12 text-left text-base sm:text-sm"
                          placeholder="6 خانات فأكثر"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3 pt-2">
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="flex-1 min-h-[48px] text-base font-bold bg-primary-600 hover:bg-primary-700 text-white whitespace-nowrap shrink-0"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin ml-2" />
                          جاري التسجيل وتفعيل الكود...
                        </>
                      ) : (
                        'اعتماد البيانات وتفعيل الاشتراك الآن'
                      )}
                    </Button>

                    {!signedInEmail && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleGoogleAndActivate}
                        disabled={isSubmitting}
                        className="min-h-[48px] px-5 border-slate-300 hover:bg-slate-50 text-slate-800 font-bold text-sm gap-2 whitespace-nowrap shrink-0"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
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
                        <span>حفظ وتفعيل عبر Google</span>
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>

        <div className="mt-5 text-center text-xs text-slate-500">
          بتفعيل الكود وإنشاء الحساب فإنك توافق على{' '}
          <Link to="/privacy" className="text-primary-700 hover:underline font-bold">
            وثيقة سياسة الخصوصية وحماية البيانات
          </Link>
          .
        </div>
      </div>
    </div>
  );
}
