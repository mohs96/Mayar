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
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { useTranslation } from '../../i18n';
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

const GOVERNORATE_EN: Record<string, string> = {
  'بغداد': 'Baghdad',
  'البصرة': 'Basra',
  'نينوى': 'Nineveh',
  'أربيل': 'Erbil',
  'النجف الأشرف': 'Najaf',
  'كربلاء المقدسة': 'Karbala',
  'بابل': 'Babylon',
  'الأنبار': 'Anbar',
  'ديالى': 'Diyala',
  'كركوك': 'Kirkuk',
  'صلاح الدين': 'Saladin',
  'واسط': 'Wasit',
  'ذي قار': 'Dhi Qar',
  'القادسية': 'Al-Qadisiyyah',
  'المثنى': 'Al-Muthanna',
  'ميسان': 'Maysan',
  'دهوك': 'Duhok',
  'السليمانية': 'Sulaymaniyah',
};

const BRANCH_EN: Record<string, string> = {
  scientific: '6th Scientific (Unified Curriculum)',
  applied: '6th Scientific — Applied',
  biological: '6th Scientific — Biological',
  distinguished: 'Distinguished Schools / Baghdad College',
};

export function Activate() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t, language } = useTranslation();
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
      setError(t('activate.errEnterCode'));
      return;
    }

    setIsCheckingCode(true);
    try {
      const check = await studentService.checkActivationCode(clean);
      if (!check.valid) {
        setVerifiedCode(null);
        setError(check.error || t('activate.errInvalidCode'));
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
      setError(err?.message || t('activate.errVerifyCode'));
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
      finalGender === 'female' ? t('activate.successFemale') : t('activate.successMale')
    );
    setTimeout(() => {
      navigate('/student', { replace: true });
    }, 850);
  };

  const validateProfileFields = (): boolean => {
    if (!verifiedCode) {
      setError(t('activate.errVerifyFirst'));
      return false;
    }
    if (gender !== 'male' && gender !== 'female') {
      setError(t('activate.errGenderRequired'));
      return false;
    }
    if (fullName.trim().length < 3) {
      setError(t('activate.errFullNameMin'));
      return false;
    }
    if (!governorate.trim()) {
      setError(t('activate.errGovernorateRequired'));
      return false;
    }
    if (school.trim().length < 2) {
      setError(t('activate.errSchoolMin'));
      return false;
    }
    const normalizedPhone = normalizeArabicDigits(phone).replace(/[\s()-]/g, '');
    if (normalizedPhone && !/^(07\d{9}|\+?9647\d{9})$/.test(normalizedPhone)) {
      setError(t('activate.errPhoneInvalid'));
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
          setError(t('activate.errEmailPassRequired'));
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
        setError(t('activate.errEmailInUse'));
      } else if (fbCode === 'auth/invalid-credential' || fbCode === 'auth/wrong-password') {
        setError(t('activate.errInvalidCred'));
      } else if (fbCode === 'auth/invalid-email') {
        setError(t('activate.errInvalidEmail'));
      } else {
        setError(err?.message || t('activate.errSubmitFailed'));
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
        setError(t('activate.errGoogleClosed'));
      } else if (err?.code === 'auth/popup-blocked') {
        setError(t('activate.errGoogleBlocked'));
      } else {
        setError(err?.message || t('activate.errGoogleFailed'));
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
            <ArrowRight className="w-4 h-4 ltr:rotate-180" />
            {t('activate.backHome')}
          </Link>

          <div className="flex items-center gap-2.5">
            <LanguageSwitcher />
            {signedInEmail && (
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t('activate.switchAccount')}
              </button>
            )}
            <span className="text-xl font-black font-cairo text-primary-700 whitespace-nowrap shrink-0">
              {t('common.brandName')}
            </span>
          </div>
        </div>

        {/* Header */}
        <div className="mb-6 space-y-1.5">
          <h1 className="text-2xl sm:text-4xl font-black font-cairo text-slate-950 tracking-tight leading-snug">
            {t('activate.pageTitle')}
          </h1>
          <p className="text-slate-600 text-sm sm:text-base max-w-2xl leading-relaxed">
            {t('activate.pageSubtitle')}
          </p>
        </div>

        {/* Pending / Suspended / Expired Notice */}
        {(isPendingStudent || redirectReason) && !isAlreadyActiveStudent && !successMsg && (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm font-semibold flex items-start gap-2.5">
            <KeyRound className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              {redirectReason === 'suspended'
                ? t('activate.noticeSuspended')
                : redirectReason === 'expired'
                  ? t('activate.noticeExpired')
                  : t('activate.noticePending')}
            </div>
          </div>
        )}

        {isAlreadyActiveStudent && !successMsg && (
          <div className="mb-5 p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-slate-800">
              {t('activate.alreadyActivePrefix')}{' '}
              <span className="font-mono font-bold text-slate-950" dir="ltr">
                {(storeUser as any)?.studentCode}
              </span>
              . {t('activate.alreadyActiveSuffix')}
            </div>
            <Link to="/student" className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto min-h-[44px] bg-primary-600 hover:bg-primary-700 text-white whitespace-nowrap shrink-0">
                {t('activate.enterDashboard')}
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
              <span>{t('activate.step1Title')}</span>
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
              <span>{t('activate.step2Title')}</span>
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
                    {t('activate.codeLabel')}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 start-0 flex items-center ps-3.5 pointer-events-none text-slate-400">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(normalizeArabicDigits(e.target.value).toUpperCase())}
                      placeholder="MYR-27-XXXX-XXXX"
                      className="w-full h-14 px-11 rounded-xl border border-slate-300 focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 outline-none text-center font-mono text-base sm:text-xl font-bold tracking-wider uppercase transition-all bg-slate-50/40"
                      dir="ltr"
                      autoFocus
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    {t('activate.codeHelp')}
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
                      {t('activate.verifyingCode')}
                    </>
                  ) : (
                    <>
                      <span>{t('activate.verifyAndContinue')}</span>
                      <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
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
                      <div className="text-xs font-bold text-emerald-800">{t('activate.codeReady')}</div>
                      <div className="font-mono font-black text-slate-900 text-sm sm:text-base tracking-wider" dir="ltr">
                        {verifiedCode}
                      </div>
                      {(verifiedAcademicYear || verifiedGroupName || verifiedExpiresAt) && (
                        <div className="text-[11px] sm:text-xs text-emerald-900 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {verifiedAcademicYear && <span>{t('activate.yearPrefix')} {verifiedAcademicYear}</span>}
                          {verifiedGroupName && <span>· {t('activate.groupPrefix')} {verifiedGroupName}</span>}
                          {verifiedExpiresAt && (
                            <span>· {t('activate.validUntilPrefix')} {formatSafeDate(verifiedExpiresAt, language === 'en' ? 'en-US' : 'ar-IQ', '')}</span>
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
                    {t('activate.changeCode')}
                  </button>
                </div>

                {hasPreassignedRoster && (
                  <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs font-medium text-sky-950">
                    {t('activate.preassignedNotice')}
                  </div>
                )}

                {/* Gender Selector - First-time Personalization */}
                <div className="space-y-2.5">
                  <label className="text-sm font-black font-cairo text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary-600" />
                    {t('activate.genderHeading')}
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setGender('male')}
                      className={cn(
                        'min-h-[56px] p-3.5 rounded-xl border-2 text-start transition-all flex items-center justify-between gap-2',
                        gender === 'male'
                          ? 'border-blue-700 bg-blue-50 text-blue-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      )}
                    >
                      <div>
                        <div className="font-black font-cairo text-sm sm:text-base">{t('activate.maleTitle')}</div>
                        <div className="text-[11px] text-slate-500">{t('activate.maleDesc')}</div>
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
                        'min-h-[56px] p-3.5 rounded-xl border-2 text-start transition-all flex items-center justify-between gap-2',
                        gender === 'female'
                          ? 'border-pink-700 bg-pink-50 text-pink-950 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      )}
                    >
                      <div>
                        <div className="font-black font-cairo text-sm sm:text-base">{t('activate.femaleTitle')}</div>
                        <div className="text-[11px] text-slate-500">{t('activate.femaleDesc')}</div>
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
                    {t('activate.personalInfoHeading')}
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <Input
                        label={gender === 'female' ? t('activate.fullNameFemaleLabel') : t('activate.fullNameMaleLabel')}
                        type="text"
                        placeholder={gender === 'female' ? t('activate.fullNameFemalePlaceholder') : t('activate.fullNameMalePlaceholder')}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="h-12 text-base"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-500" />
                        {t('activate.governorateLabel')}
                      </label>
                      <select
                        value={governorate}
                        onChange={(e) => setGovernorate(e.target.value)}
                        required
                        className="flex h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        <option value="">{t('activate.governoratePlaceholder')}</option>
                        {IRAQ_GOVERNORATES.map((gov) => (
                          <option key={gov} value={gov}>
                            {language === 'en' ? GOVERNORATE_EN[gov] || gov : gov}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <School className="w-3.5 h-3.5 text-slate-500" />
                        {t('activate.schoolLabel')}
                      </label>
                      <Input
                        type="text"
                        placeholder={t('activate.schoolPlaceholder')}
                        value={school}
                        onChange={(e) => setSchool(e.target.value)}
                        className="h-12 text-base sm:text-sm"
                        required
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                        {t('activate.branchLabel')}
                      </label>
                      <select
                        value={branch}
                        onChange={(e) => setBranch(e.target.value)}
                        className="flex h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        {SCIENTIFIC_BRANCH_OPTIONS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {language === 'en' ? BRANCH_EN[b.value] || b.label : b.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <Input
                        label={t('activate.sectionLabel')}
                        type="text"
                        placeholder={t('activate.sectionPlaceholder')}
                        value={section}
                        onChange={(e) => setSection(e.target.value)}
                        className="h-12 text-base sm:text-sm"
                      />
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-500" />
                        {t('activate.phoneLabel')}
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
                          {t('activate.maskedPhoneHelp', { masked: preassignedMaskedPhone })}
                        </p>
                      )}
                    </div>

                    <div>
                      <Input
                        label={t('activate.parentPhoneLabel')}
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
                        label={t('activate.studyGoalLabel')}
                        type="text"
                        placeholder={t('activate.studyGoalPlaceholder')}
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
                        <span className="text-slate-500">{t('activate.linkedAccountPrefix')} </span>
                        <strong className="font-mono text-slate-900" dir="ltr">
                          {signedInEmail}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-black font-cairo text-slate-900">
                          {t('activate.accountSectionTitle')}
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
                            {t('activate.tabNewAccount')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuthTab('existing_account')}
                            className={cn(
                              'min-h-[36px] px-3 py-1 rounded-md transition-all whitespace-nowrap shrink-0',
                              authTab === 'existing_account' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500'
                            )}
                          >
                            {t('activate.tabExistingAccount')}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Input
                          label={t('activate.emailLabel')}
                          type="email"
                          dir="ltr"
                          className="h-12 text-left text-base sm:text-sm"
                          placeholder="student@gmail.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                        <Input
                          label={t('activate.passwordLabel')}
                          type="password"
                          dir="ltr"
                          className="h-12 text-left text-base sm:text-sm"
                          placeholder={t('activate.passwordPlaceholder')}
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
                      className="flex-1 min-h-[48px] text-base font-bold bg-primary-600 hover:bg-primary-700 text-white whitespace-nowrap shrink-0 gap-2"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          {t('activate.submittingBtn')}
                        </>
                      ) : (
                        t('activate.submitBtn')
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
                        <span>{t('activate.googleActivateBtn')}</span>
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>

        <div className="mt-5 text-center text-xs text-slate-500">
          {t('activate.footerPrefix')}{' '}
          <Link to="/privacy" className="text-primary-700 hover:underline font-bold">
            {t('activate.footerPrivacyLink')}
          </Link>
          .
        </div>
      </div>
    </div>
  );
}
