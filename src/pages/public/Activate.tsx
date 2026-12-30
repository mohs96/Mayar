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
import { motion, useReducedMotion } from 'motion/react';
import { auth } from '../../firebase/config';
import { applyAuthPersistence, getRememberMePreference } from '../../lib/authPersistence';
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
import { GoogleIcon, PortalBrandMark } from '../../components/auth/authPortalHelpers';
import { useTranslation } from '../../i18n';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  School,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
  Users,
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
  scientific: '6th Scientific (Unified)',
  applied: '6th Scientific — Applied',
  biological: '6th Scientific — Biological',
  distinguished: 'Distinguished / Baghdad College',
};

interface PassLogoMarkProps {
  compact?: boolean;
}

function PassLogoMark({ compact = false }: PassLogoMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = compact ? 'w-7 h-7' : 'w-9 h-9';

  return (
    <span className="inline-flex items-center gap-2 shrink-0">
      {!imgFailed ? (
        <img
          src="/logo.png"
          alt="شعار مِعيار"
          onError={() => setImgFailed(true)}
          className={cn(dim, 'rounded-lg object-contain shrink-0')}
          referrerPolicy="no-referrer"
        />
      ) : (
        <span
          className={cn(
            dim,
            'rounded-lg bg-[#4D3C82] border border-[#8B85C9]/45 flex items-center justify-center shrink-0'
          )}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className={compact ? 'w-4 h-4' : 'w-5 h-5'}
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M6 24V10L16 19L26 10V24"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="9" r="2.2" fill="#F0B775" />
          </svg>
        </span>
      )}
      <span className={cn('font-cairo font-black text-white tracking-tight', compact ? 'text-sm' : 'text-lg')}>
        مِعيار
      </span>
    </span>
  );
}

interface LiveStudentPassProps {
  language: 'ar' | 'en';
  compact?: boolean;
  codePreview: string;
  isVerified: boolean;
  verifiedAcademicYear: string;
  verifiedGroupName: string;
  verifiedExpiresAt: string;
  fullName: string;
  gender: StudentGender | '';
  governorate: string;
  school: string;
  branchLabel: string;
  studyGoal: string;
  step1Done: boolean;
  step2Done: boolean;
  step3Done: boolean;
}

function LiveStudentPass({
  language,
  compact = false,
  codePreview,
  isVerified,
  verifiedAcademicYear,
  verifiedGroupName,
  verifiedExpiresAt,
  fullName,
  gender,
  governorate,
  school,
  branchLabel,
  studyGoal,
  step1Done,
  step2Done,
  step3Done,
}: LiveStudentPassProps) {
  const prefersReducedMotion = useReducedMotion();
  const isEn = language === 'en';
  const displayName =
    fullName.trim() ||
    (gender === 'female'
      ? isEn
        ? 'Your Full Name'
        : 'اسم الطالبة الكامل'
      : isEn
        ? 'Your Full Name'
        : 'اسم الطالب الكامل');

  const displayGov = governorate
    ? isEn
      ? GOVERNORATE_EN[governorate] || governorate
      : governorate
    : isEn
      ? 'Governorate'
      : 'المحافظة';

  const displaySchool = school.trim() || (isEn ? 'School Name' : 'اسم المدرسة');

  const accentBorder =
    gender === 'female'
      ? 'border-pink-400/45'
      : gender === 'male'
        ? 'border-sky-400/45'
        : 'border-[#8B85C9]/35';

  const accentRibbon =
    gender === 'female'
      ? 'from-pink-400 via-[#F0B775] to-[#8B85C9]'
      : gender === 'male'
        ? 'from-sky-400 via-[#F0B775] to-[#8B85C9]'
        : 'from-[#F0B775] via-[#8B85C9] to-[#4D3C82]';

  const accentGlow =
    gender === 'female'
      ? 'bg-pink-500/20'
      : gender === 'male'
        ? 'bg-sky-500/20'
        : 'bg-[#8B85C9]/20';

  const themeBadge =
    gender === 'female'
      ? {
          label: isEn ? 'Rose Theme' : 'ثيم وردي',
          className: 'bg-pink-500/20 border-pink-300/35 text-pink-100',
        }
      : gender === 'male'
        ? {
            label: isEn ? 'Royal Blue' : 'ثيم أزرق ملكي',
            className: 'bg-sky-500/20 border-sky-300/35 text-sky-100',
          }
        : null;

  if (compact) {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-2xl border bg-gradient-to-br from-[#1E1B3A] via-[#2B2252] to-[#4D3C82] text-white p-4 shadow-lg transition-colors duration-300',
          accentBorder
        )}
      >
        <div className={cn('absolute top-0 inset-x-0 h-1 bg-gradient-to-r', accentRibbon)} />
        <svg
          className="absolute inset-0 w-full h-full opacity-[0.14] pointer-events-none"
          viewBox="0 0 400 160"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path d="M0 40H400M0 80H400M0 120H400M80 0V160M160 0V160M240 0V160M320 0V160" stroke="#8B85C9" strokeWidth="0.6" />
          <circle cx="340" cy="30" r="68" stroke="#F0B775" strokeWidth="0.8" strokeDasharray="3 4" />
        </svg>

        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <PassLogoMark compact />
              {isVerified && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0B775]/20 border border-[#F0B775]/50 text-[#F8D8B0] text-[10px] font-bold whitespace-nowrap">
                  <BadgeCheck className="w-3 h-3" />
                  {isEn ? 'Verified' : 'موثّق'}
                </span>
              )}
            </div>
            <p className="font-cairo font-black text-sm text-white truncate">{displayName}</p>
            <p className="text-[11px] text-[#CFC9E8] truncate">
              {displayGov} · {displaySchool}
            </p>
          </div>

          <div className="text-end shrink-0 space-y-1">
            <span className="block text-[9px] uppercase tracking-widest text-[#B8B2D8] font-bold">
              {isEn ? 'Student Pass' : 'بطاقة الطالب'}
            </span>
            <span
              dir="ltr"
              className="inline-block font-mono text-[11px] font-bold tracking-wider px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-[#F8D8B0]"
            >
              {codePreview || 'MYR-27-XXXX'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-black font-cairo text-[#4D3C82] tracking-wide">
          {isEn ? 'LIVE MIYAR STUDENT PASS' : 'بطاقة عضوية مِعيار الحية'}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5E597D]">
          <span
            className={cn(
              'w-2 h-2 rounded-full transition-colors',
              isVerified ? 'bg-[#F0B775] shadow-[0_0_8px_#F0B775]' : 'bg-[#8B85C9]'
            )}
          />
          {isVerified
            ? isEn
              ? 'Code Authenticated'
              : 'تم توثيق الكود'
            : isEn
              ? 'Live Preview'
              : 'معاينة فورية'}
        </span>
      </div>

      {/* Main Architectural Pass Card */}
      <div
        className={cn(
          'relative overflow-hidden rounded-3xl border bg-gradient-to-br from-[#191433] via-[#2A2150] to-[#4D3C82] text-white shadow-[0_24px_56px_-20px_rgba(30,27,58,0.55)] transition-all duration-300',
          accentBorder
        )}
      >
        {/* Top Accent Ribbon */}
        <div className={cn('h-1.5 w-full bg-gradient-to-r transition-all duration-500', accentRibbon)} />

        {/* Ambient Corner Glow */}
        <div
          className={cn(
            'absolute -top-20 -end-20 w-56 h-56 rounded-full blur-3xl pointer-events-none transition-colors duration-500',
            accentGlow
          )}
        />
        <div className="absolute -bottom-24 -start-16 w-48 h-48 rounded-full bg-[#F0B775]/10 blur-3xl pointer-events-none" />

        {/* Subtle Cartesian & Architectural Linework */}
        <svg
          className="absolute inset-0 w-full h-full opacity-[0.16] pointer-events-none"
          viewBox="0 0 420 520"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M0 64H420M0 128H420M0 192H420M0 256H420M0 320H420M0 384H420M0 448H420M70 0V520M140 0V520M210 0V520M280 0V520M350 0V520"
            stroke="#8B85C9"
            strokeWidth="0.5"
          />
          <circle cx="370" cy="110" r="95" stroke="#8B85C9" strokeWidth="0.9" />
          <circle cx="370" cy="110" r="138" stroke="#F0B775" strokeWidth="0.7" strokeDasharray="4 6" />
          <path d="M-20 430 Q 170 280 440 370" stroke="#8B85C9" strokeWidth="0.9" fill="none" />
        </svg>

        <div className="relative z-10 p-6 space-y-6">
          {/* Card Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <PassLogoMark />
              <p className="text-[11px] font-medium text-[#CFC9E8]">
                {isEn
                  ? '6th Preparatory Scientific · Mathematics'
                  : 'السادس الإعدادي العلمي · الرياضيات'}
              </p>
            </div>

            <motion.div
              initial={false}
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : isVerified
                    ? { scale: [0.92, 1.04, 1], opacity: 1 }
                    : { scale: 1, opacity: 0.9 }
              }
              transition={{ duration: 0.4 }}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold whitespace-nowrap shrink-0 transition-all',
                isVerified
                  ? 'bg-[#F0B775]/20 border-[#F0B775]/65 text-[#FDE4C4] shadow-[0_0_20px_-4px_rgba(240,183,117,0.65)]'
                  : 'bg-white/5 border-white/15 text-[#CFC9E8]'
              )}
            >
              {isVerified ? (
                <>
                  <BadgeCheck className="w-3.5 h-3.5 text-[#F0B775]" />
                  <span>{isEn ? 'Verified Seal' : 'موثّق'}</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-3.5 text-[#8B85C9]" />
                  <span>{isEn ? 'Pending Code' : 'بانتظار الكود'}</span>
                </>
              )}
            </motion.div>
          </div>

          {/* Academic Metadata Pills */}
          {(verifiedAcademicYear || verifiedGroupName || themeBadge) && (
            <div className="flex flex-wrap items-center gap-2">
              {verifiedAcademicYear && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-[11px] font-bold text-white">
                  <GraduationCap className="w-3.5 h-3.5 text-[#F0B775]" />
                  <span>{verifiedAcademicYear}</span>
                </span>
              )}
              {verifiedGroupName && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#8B85C9]/20 border border-[#8B85C9]/35 text-[11px] font-bold text-[#EBE8F9]">
                  <Users className="w-3.5 h-3.5 text-[#F0B775]" />
                  <span>{verifiedGroupName}</span>
                </span>
              )}
              {themeBadge && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold',
                    themeBadge.className
                  )}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{themeBadge.label}</span>
                </span>
              )}
            </div>
          )}

          {/* Student Name & Location */}
          <div className="space-y-3 pt-1">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-[#B8B2D8] mb-1">
                {gender === 'female'
                  ? isEn
                    ? 'Student Name'
                    : 'اسم الطالبة'
                  : isEn
                    ? 'Student Name'
                    : 'اسم الطالب'}
              </span>
              <h2
                className={cn(
                  'font-cairo font-black text-2xl leading-snug tracking-tight transition-colors',
                  fullName.trim() ? 'text-white' : 'text-white/45'
                )}
              >
                {displayName}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white/[0.06] border border-white/10 p-3 space-y-1">
                <span className="flex items-center gap-1 text-[10px] font-semibold text-[#B8B2D8]">
                  <MapPin className="w-3 h-3 text-[#F0B775]" />
                  {isEn ? 'Governorate' : 'المحافظة'}
                </span>
                <p className={cn('font-bold truncate', governorate ? 'text-white' : 'text-white/45')}>
                  {displayGov}
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.06] border border-white/10 p-3 space-y-1">
                <span className="flex items-center gap-1 text-[10px] font-semibold text-[#B8B2D8]">
                  <School className="w-3 h-3 text-[#F0B775]" />
                  {isEn ? 'School' : 'المدرسة'}
                </span>
                <p className={cn('font-bold truncate', school.trim() ? 'text-white' : 'text-white/45')}>
                  {displaySchool}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#B8B2D8] font-medium shrink-0">
                {isEn ? 'Track' : 'الفرع الدراسي'}
              </span>
              <span className="font-bold text-white truncate">{branchLabel}</span>
            </div>

            {/* Study Goal Slot */}
            <div className="rounded-xl bg-[#F0B775]/10 border border-[#F0B775]/25 px-3.5 py-2.5 flex items-start gap-2">
              <Target className="w-4 h-4 text-[#F0B775] shrink-0 mt-0.5" />
              <p
                className={cn(
                  'text-xs leading-relaxed',
                  studyGoal.trim() ? 'text-[#FDF0DE] font-semibold' : 'text-[#D6CEE8]/80 italic'
                )}
              >
                {studyGoal.trim() ||
                  (isEn
                    ? 'Set your target score or dream major in Step 2.'
                    : 'اكتب هدفك الدراسي أو المعدل الذي تطمح إليه في الخطوة الثانية.')}
              </p>
            </div>
          </div>

          {/* Code Strip */}
          <div className="rounded-2xl bg-[#110D24]/75 border border-[#8B85C9]/25 px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-widest text-[#9D96C4]">
                {isEn ? 'Activation ID' : 'رقم الاشتراك'}
              </span>
              <span
                dir="ltr"
                className={cn(
                  'font-mono font-black text-sm sm:text-base tracking-widest',
                  isVerified ? 'text-[#F8D8B0]' : codePreview ? 'text-white' : 'text-white/35'
                )}
              >
                {codePreview || 'MYR-27-XXXX-XXXX'}
              </span>
            </div>
            {verifiedExpiresAt && (
              <div className="text-end shrink-0">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-[#9D96C4]">
                  {isEn ? 'Valid Until' : 'صالح حتى'}
                </span>
                <span className="text-[11px] font-bold text-[#E7E3F6]">
                  {formatSafeDate(verifiedExpiresAt, isEn ? 'en-US' : 'ar-IQ', '')}
                </span>
              </div>
            )}
          </div>

          {/* 3-Stage Live Onboarding Progress */}
          <div className="pt-1 border-t border-white/10">
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: isEn ? '1. Code' : '١. الكود', done: step1Done },
                { label: isEn ? '2. Profile' : '٢. الهوية', done: step2Done },
                { label: isEn ? '3. Account' : '٣. الحساب', done: step3Done },
              ].map((stage) => (
                <div
                  key={stage.label}
                  className={cn(
                    'flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors',
                    stage.done
                      ? 'bg-[#F0B775]/18 border-[#F0B775]/45 text-[#FDE4C4]'
                      : 'bg-white/[0.04] border-white/10 text-[#A8A1CC]'
                  )}
                >
                  {stage.done && <Check className="w-3 h-3 text-[#F0B775] shrink-0" />}
                  <span className="truncate">{stage.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Trust Strip */}
      <div className="rounded-2xl bg-white/80 border border-[#DDD9EE] p-4 flex items-start gap-3 text-xs text-[#4E4A6E]">
        <ShieldCheck className="w-5 h-5 text-[#4D3C82] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {isEn
            ? 'Your pass links permanently to your account after verification so your progress, ministerial practice, and study plan stay synced across devices.'
            : 'تُربط هذه البطاقة بحسابك فور إتمام التفعيل لتبقى خطتك الدراسية، تقدمك في المنهج، والأسئلة الوزارية محفوظة ومتزامنة عبر أجهزتك.'}
        </p>
      </div>
    </div>
  );
}

export function Activate() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const { refreshUser } = useAuth();
  const { user: storeUser, logout } = useAuthStore();
  const prefersReducedMotion = useReducedMotion();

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

      if (
        pre &&
        (pre.fullName ||
          pre.governorate ||
          pre.school ||
          pre.phone ||
          pre.maskedPhone ||
          pre.groupId ||
          pre.gender)
      ) {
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

        await applyAuthPersistence(auth, getRememberMePreference());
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
        await applyAuthPersistence(auth, getRememberMePreference());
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

  const selectedBranchObj = SCIENTIFIC_BRANCH_OPTIONS.find((b) => b.value === branch);
  const localizedBranchLabel =
    language === 'en'
      ? BRANCH_EN[branch] || selectedBranchObj?.label || branch
      : selectedBranchObj?.label || branch;

  const step1Done = Boolean(verifiedCode);
  const step2Done =
    (gender === 'male' || gender === 'female') &&
    fullName.trim().length >= 3 &&
    Boolean(governorate.trim()) &&
    school.trim().length >= 2;
  const step3Done = Boolean(signedInEmail) || (Boolean(email.trim()) && password.length >= 6);

  return (
    <div
      className={cn(
        'min-h-screen font-tajawal transition-colors duration-300 relative overflow-x-clip',
        gender === 'female'
          ? 'bg-[#FCF6F9]'
          : gender === 'male'
            ? 'bg-[#F5F8FC]'
            : 'bg-[#F8F7FC]'
      )}
    >
      {/* Subtle Architectural Blueprint Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.42] [background-image:linear-gradient(to_right,rgba(139,133,201,0.09)_1px,transparent_1px),linear-gradient(to_bottom,rgba(139,133,201,0.09)_1px,transparent_1px)] [background-size:48px_48px]"
      />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
        {/* Top Navigation Bar */}
        <header className="flex items-center justify-between gap-3 mb-6 sm:mb-8">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="shrink-0" aria-label={t('common.brandName')}>
              <PortalBrandMark variant="light" size="sm" />
            </Link>
            <span className="hidden sm:inline-block h-5 w-px bg-[#DDD9EE]" aria-hidden="true" />
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-2 text-[#5E597D] hover:text-[#1E1B3A] font-bold text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />
              {t('activate.backHome')}
            </Link>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageSwitcher />
            {signedInEmail && (
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-[#DDD9EE] bg-white text-xs font-bold text-[#353057] hover:bg-[#F3F1FA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('activate.switchAccount')}</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Back Link */}
        <Link
          to="/"
          className="sm:hidden inline-flex items-center gap-1.5 mb-3 text-[#5E597D] hover:text-[#1E1B3A] font-bold text-xs whitespace-nowrap"
        >
          <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />
          {t('activate.backHome')}
        </Link>

        {/* Page Intro */}
        <div className="mb-6 sm:mb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-[11px] font-black uppercase tracking-widest text-[#4D3C82]">
              {language === 'en' ? 'STUDENT ONBOARDING ATELIER' : 'تفعيل عضوية الطالب'}
            </p>
            <h1 className="text-2xl sm:text-4xl font-black font-cairo text-[#1E1B3A] tracking-tight leading-snug">
              {t('activate.pageTitle')}
            </h1>
            <p className="text-[#5E597D] text-sm sm:text-base leading-relaxed">
              {t('activate.pageSubtitle')}
            </p>
          </div>
          {!signedInEmail && (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4D3C82] hover:text-[#3A2C66] whitespace-nowrap shrink-0"
            >
              <span>{language === 'en' ? 'Already activated? Sign in' : 'لديك حساب مفعّل؟ تسجيل الدخول'}</span>
              <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
            </Link>
          )}
        </div>

        {/* Pending / Suspended / Expired Notice */}
        {(isPendingStudent || redirectReason) && !isAlreadyActiveStudent && !successMsg && (
          <div className="mb-5 p-4 rounded-2xl bg-[#FDF5EA] border border-[#F0B775]/60 text-[#693D0B] text-xs sm:text-sm font-semibold flex items-start gap-2.5">
            <KeyRound className="w-5 h-5 text-[#B46914] shrink-0 mt-0.5" />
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
          <div className="mb-5 p-4 rounded-2xl bg-white border border-[#DDD9EE] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="text-xs sm:text-sm text-[#353057]">
              {t('activate.alreadyActivePrefix')}{' '}
              <span className="font-mono font-bold text-[#1E1B3A]" dir="ltr">
                {(storeUser as any)?.studentCode}
              </span>
              . {t('activate.alreadyActiveSuffix')}
            </div>
            <Link to="/student" className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto min-h-[44px] bg-[#4D3C82] hover:bg-[#3A2C66] text-white whitespace-nowrap shrink-0">
                {t('activate.enterDashboard')}
              </Button>
            </Link>
          </div>
        )}

        {/* Mobile Compact Live Pass Preview */}
        <div className="lg:hidden mb-5">
          <LiveStudentPass
            language={language}
            compact
            codePreview={verifiedCode || code.trim()}
            isVerified={Boolean(verifiedCode)}
            verifiedAcademicYear={verifiedAcademicYear}
            verifiedGroupName={verifiedGroupName}
            verifiedExpiresAt={verifiedExpiresAt}
            fullName={fullName}
            gender={gender}
            governorate={governorate}
            school={school}
            branchLabel={localizedBranchLabel}
            studyGoal={studyGoal}
            step1Done={step1Done}
            step2Done={step2Done}
            step3Done={step3Done}
          />
        </div>

        {/* Main Split-Screen Atelier */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Form Column */}
          <div className="lg:col-span-7 min-w-0">
            <div className="bg-white rounded-3xl border border-[#DDD9EE] shadow-[0_14px_40px_-24px_rgba(30,27,58,0.28)] overflow-hidden">
              {/* 3-Step Visual Progress Rail */}
              <div className="grid grid-cols-3 border-b border-[#EBE8F4] bg-[#FAF9FD] text-xs font-bold">
                <div
                  className={cn(
                    'p-3 sm:p-4 flex items-center justify-center sm:justify-start gap-2 border-b-2 transition-colors',
                    step1Done
                      ? 'border-[#F0B775] text-[#4D3C82] bg-white'
                      : 'border-[#4D3C82] text-[#1E1B3A] bg-white'
                  )}
                >
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0',
                      step1Done ? 'bg-[#F0B775] text-[#1E1B3A]' : 'bg-[#4D3C82] text-white'
                    )}
                  >
                    {step1Done ? <Check className="w-3.5 h-3.5" /> : '1'}
                  </span>
                  <span className="truncate">{t('activate.step1Title')}</span>
                </div>

                <div
                  className={cn(
                    'p-3 sm:p-4 flex items-center justify-center sm:justify-start gap-2 border-b-2 transition-colors',
                    step2Done
                      ? 'border-[#F0B775] text-[#4D3C82] bg-white'
                      : step1Done
                        ? 'border-[#4D3C82] text-[#1E1B3A] bg-white'
                        : 'border-transparent text-[#8E89AD]'
                  )}
                >
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0',
                      step2Done
                        ? 'bg-[#F0B775] text-[#1E1B3A]'
                        : step1Done
                          ? 'bg-[#4D3C82] text-white'
                          : 'bg-[#E6E3F1] text-[#6D678F]'
                    )}
                  >
                    {step2Done ? <Check className="w-3.5 h-3.5" /> : '2'}
                  </span>
                  <span className="truncate">{t('activate.step2Title')}</span>
                </div>

                <div
                  className={cn(
                    'p-3 sm:p-4 flex items-center justify-center sm:justify-start gap-2 border-b-2 transition-colors',
                    step3Done && step1Done
                      ? 'border-[#F0B775] text-[#4D3C82] bg-white'
                      : step1Done && step2Done
                        ? 'border-[#4D3C82] text-[#1E1B3A] bg-white'
                        : 'border-transparent text-[#8E89AD]'
                  )}
                >
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0',
                      step3Done && step1Done
                        ? 'bg-[#F0B775] text-[#1E1B3A]'
                        : step1Done && step2Done
                          ? 'bg-[#4D3C82] text-white'
                          : 'bg-[#E6E3F1] text-[#6D678F]'
                    )}
                  >
                    {step3Done && step1Done ? <Check className="w-3.5 h-3.5" /> : '3'}
                  </span>
                  <span className="truncate">
                    {language === 'en' ? 'Link Account' : 'ربط الحساب'}
                  </span>
                </div>
              </div>

              <div className="p-5 sm:p-8 space-y-6">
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

                {/* Step 1 Form: Verify Activation Code */}
                {!verifiedCode ? (
                  <form onSubmit={handleVerifyCode} className="space-y-6">
                    <div className="space-y-2">
                      <label className="block text-sm font-black font-cairo text-[#1E1B3A]">
                        {t('activate.codeLabel')}
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 start-0 flex items-center ps-4 pointer-events-none text-[#8B85C9]">
                          <KeyRound className="w-5 h-5" />
                        </div>
                        <input
                          type="text"
                          value={code}
                          onChange={(e) =>
                            setCode(normalizeArabicDigits(e.target.value).toUpperCase())
                          }
                          placeholder="MYR-27-XXXX-XXXX"
                          className="w-full h-14 px-12 rounded-2xl border-2 border-[#DDD9EE] focus:border-[#4D3C82] focus:ring-4 focus:ring-[#8B85C9]/20 outline-none text-center font-mono text-base sm:text-xl font-black tracking-widest uppercase transition-all bg-[#F8F7FC] text-[#1E1B3A]"
                          dir="ltr"
                          autoFocus
                        />
                      </div>
                      <p className="text-xs text-[#5E597D] leading-relaxed">
                        {t('activate.codeHelp')}
                      </p>
                    </div>

                    <Button
                      type="submit"
                      disabled={isCheckingCode || !code.trim()}
                      className="w-full min-h-[50px] rounded-2xl text-base font-black bg-[#4D3C82] hover:bg-[#3A2C66] text-white gap-2 shadow-[0_10px_24px_-10px_rgba(77,60,130,0.65)]"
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

                    <div className="pt-4 border-t border-[#EBE8F4] grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] text-[#5E597D]">
                      <div className="flex items-start gap-2">
                        <BadgeCheck className="w-4 h-4 text-[#4D3C82] shrink-0 mt-0.5" />
                        <span>
                          {language === 'en'
                            ? 'Instant code check before signup.'
                            : 'فحص فوري للكود قبل إنشاء الحساب.'}
                        </span>
                      </div>
                      <div className="flex items-start gap-2">
                        <Sparkles className="w-4 h-4 text-[#B46914] shrink-0 mt-0.5" />
                        <span>
                          {language === 'en'
                            ? 'Choose your preferred theme color.'
                            : 'اختر ألوان واجهتك المفضلة مباشرة.'}
                        </span>
                      </div>
                      <div className="flex items-start gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#4D3C82] shrink-0 mt-0.5" />
                        <span>
                          {language === 'en'
                            ? 'Secure Google or Email sign-in.'
                            : 'ربط آمن عبر Google أو البريد.'}
                        </span>
                      </div>
                    </div>
                  </form>
                ) : (
                  <motion.form
                    onSubmit={handleSubmitFullRegistration}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}
                    className="space-y-6"
                  >
                    {/* Verified Code Summary Bar */}
                    <div className="p-4 rounded-2xl bg-[#FDF5EA] border border-[#F0B775]/65 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#4D3C82] text-[#F0B775] flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[#945611]">
                            {t('activate.codeReady')}
                          </div>
                          <div
                            className="font-mono font-black text-[#1E1B3A] text-sm sm:text-base tracking-wider"
                            dir="ltr"
                          >
                            {verifiedCode}
                          </div>
                          {(verifiedAcademicYear || verifiedGroupName || verifiedExpiresAt) && (
                            <div className="text-[11px] text-[#5C3A12] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {verifiedAcademicYear && (
                                <span>
                                  {t('activate.yearPrefix')} {verifiedAcademicYear}
                                </span>
                              )}
                              {verifiedGroupName && (
                                <span>
                                  · {t('activate.groupPrefix')} {verifiedGroupName}
                                </span>
                              )}
                              {verifiedExpiresAt && (
                                <span>
                                  · {t('activate.validUntilPrefix')}{' '}
                                  {formatSafeDate(
                                    verifiedExpiresAt,
                                    language === 'en' ? 'en-US' : 'ar-IQ',
                                    ''
                                  )}
                                </span>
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
                          setVerifiedBatchId('');
                          setPreassignedMaskedPhone('');
                          setError('');
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-[#E5C294] bg-white/80 text-xs font-bold text-[#693D0B] hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {t('activate.changeCode')}
                      </button>
                    </div>

                    {hasPreassignedRoster && (
                      <div className="p-3.5 rounded-xl bg-[#F3F1FA] border border-[#8B85C9]/40 text-xs font-semibold text-[#2E2654]">
                        {t('activate.preassignedNotice')}
                      </div>
                    )}

                    {/* Gender Selector - Live Theme Preview */}
                    <div className="space-y-2.5">
                      <label className="text-sm font-black font-cairo text-[#1E1B3A] flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#4D3C82]" />
                        {t('activate.genderHeading')}
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setGender('male')}
                          className={cn(
                            'min-h-[60px] p-3.5 rounded-2xl border-2 text-start transition-all flex items-center justify-between gap-2 cursor-pointer',
                            gender === 'male'
                              ? 'border-blue-700 bg-blue-50 text-blue-950 shadow-xs'
                              : 'border-[#E6E3F1] bg-[#FAF9FD] text-[#353057] hover:border-[#8B85C9]'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="font-black font-cairo text-sm sm:text-base">
                              {t('activate.maleTitle')}
                            </div>
                            <div className="text-[11px] text-[#5E597D] truncate">
                              {t('activate.maleDesc')}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center',
                              gender === 'male'
                                ? 'border-blue-700 bg-blue-700'
                                : 'border-[#BDB8D8]'
                            )}
                          >
                            {gender === 'male' && (
                              <span className="w-2 h-2 rounded-full bg-white" />
                            )}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setGender('female')}
                          className={cn(
                            'min-h-[60px] p-3.5 rounded-2xl border-2 text-start transition-all flex items-center justify-between gap-2 cursor-pointer',
                            gender === 'female'
                              ? 'border-pink-700 bg-pink-50 text-pink-950 shadow-xs'
                              : 'border-[#E6E3F1] bg-[#FAF9FD] text-[#353057] hover:border-[#8B85C9]'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="font-black font-cairo text-sm sm:text-base">
                              {t('activate.femaleTitle')}
                            </div>
                            <div className="text-[11px] text-[#5E597D] truncate">
                              {t('activate.femaleDesc')}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center',
                              gender === 'female'
                                ? 'border-pink-700 bg-pink-700'
                                : 'border-[#BDB8D8]'
                            )}
                          >
                            {gender === 'female' && (
                              <span className="w-2 h-2 rounded-full bg-white" />
                            )}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Complete Student Information */}
                    <div className="space-y-4">
                      <h2 className="text-base font-black font-cairo text-[#1E1B3A] flex items-center gap-2 border-b border-[#EBE8F4] pb-2.5">
                        <UserCheck className="w-4 h-4 text-[#4D3C82]" />
                        {t('activate.personalInfoHeading')}
                      </h2>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                          <Input
                            label={
                              gender === 'female'
                                ? t('activate.fullNameFemaleLabel')
                                : t('activate.fullNameMaleLabel')
                            }
                            type="text"
                            placeholder={
                              gender === 'female'
                                ? t('activate.fullNameFemalePlaceholder')
                                : t('activate.fullNameMalePlaceholder')
                            }
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            className="h-12 text-base rounded-xl border-[#DDD9EE]"
                            required
                          />
                        </div>

                        <div>
                          <label className="text-sm font-semibold text-[#353057] mb-1.5 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#8B85C9]" />
                            {t('activate.governorateLabel')}
                          </label>
                          <select
                            value={governorate}
                            onChange={(e) => setGovernorate(e.target.value)}
                            required
                            className="flex h-12 w-full rounded-xl border border-[#DDD9EE] bg-white px-3 py-2 text-base sm:text-sm text-[#1E1B3A] focus:outline-none focus:ring-2 focus:ring-[#4D3C82]/25 focus:border-[#4D3C82]"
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
                          <label className="text-sm font-semibold text-[#353057] mb-1.5 flex items-center gap-1.5">
                            <School className="w-3.5 h-3.5 text-[#8B85C9]" />
                            {t('activate.schoolLabel')}
                          </label>
                          <Input
                            type="text"
                            placeholder={t('activate.schoolPlaceholder')}
                            value={school}
                            onChange={(e) => setSchool(e.target.value)}
                            className="h-12 text-base sm:text-sm rounded-xl border-[#DDD9EE]"
                            required
                          />
                        </div>

                        <div>
                          <label className="text-sm font-semibold text-[#353057] block mb-1.5">
                            {t('activate.branchLabel')}
                          </label>
                          <select
                            value={branch}
                            onChange={(e) => setBranch(e.target.value)}
                            className="flex h-12 w-full rounded-xl border border-[#DDD9EE] bg-white px-3 py-2 text-base sm:text-sm text-[#1E1B3A] focus:outline-none focus:ring-2 focus:ring-[#4D3C82]/25 focus:border-[#4D3C82]"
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
                            className="h-12 text-base sm:text-sm rounded-xl border-[#DDD9EE]"
                          />
                        </div>

                        <div>
                          <label className="text-sm font-semibold text-[#353057] mb-1.5 flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-[#8B85C9]" />
                            {t('activate.phoneLabel')}
                          </label>
                          <Input
                            type="tel"
                            dir="ltr"
                            className="h-12 text-left font-mono text-base sm:text-sm rounded-xl border-[#DDD9EE]"
                            placeholder={preassignedMaskedPhone || '07701234567'}
                            value={phone}
                            onChange={(e) => setPhone(normalizeArabicDigits(e.target.value))}
                          />
                          {preassignedMaskedPhone && !phone && (
                            <p className="text-[11px] text-[#5E597D] mt-1">
                              {t('activate.maskedPhoneHelp', { masked: preassignedMaskedPhone })}
                            </p>
                          )}
                        </div>

                        <div>
                          <Input
                            label={t('activate.parentPhoneLabel')}
                            type="tel"
                            dir="ltr"
                            className="h-12 text-left font-mono text-base sm:text-sm rounded-xl border-[#DDD9EE]"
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
                            className="h-12 text-base sm:text-sm rounded-xl border-[#DDD9EE]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Account Connection Step */}
                    <div className="border-t border-[#EBE8F4] pt-5 space-y-4">
                      {signedInEmail ? (
                        <div className="p-3.5 rounded-xl bg-[#F8F7FC] border border-[#DDD9EE] flex items-center justify-between gap-3">
                          <div className="text-xs sm:text-sm break-all">
                            <span className="text-[#5E597D]">
                              {t('activate.linkedAccountPrefix')}{' '}
                            </span>
                            <strong className="font-mono text-[#1E1B3A]" dir="ltr">
                              {signedInEmail}
                            </strong>
                          </div>
                          <CheckCircle2 className="w-5 h-5 text-[#4D3C82] shrink-0" />
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-black font-cairo text-[#1E1B3A]">
                              {t('activate.accountSectionTitle')}
                            </h3>
                            <div className="flex bg-[#F3F1FA] p-1 rounded-xl border border-[#DDD9EE] text-xs font-bold">
                              <button
                                type="button"
                                onClick={() => setAuthTab('new_account')}
                                className={cn(
                                  'min-h-[36px] px-3 py-1 rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer',
                                  authTab === 'new_account'
                                    ? 'bg-white text-[#1E1B3A] shadow-2xs'
                                    : 'text-[#5E597D]'
                                )}
                              >
                                {t('activate.tabNewAccount')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setAuthTab('existing_account')}
                                className={cn(
                                  'min-h-[36px] px-3 py-1 rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer',
                                  authTab === 'existing_account'
                                    ? 'bg-white text-[#1E1B3A] shadow-2xs'
                                    : 'text-[#5E597D]'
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
                              className="h-12 text-left text-base sm:text-sm rounded-xl border-[#DDD9EE]"
                              placeholder="student@gmail.com"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                            />
                            <Input
                              label={t('activate.passwordLabel')}
                              type="password"
                              dir="ltr"
                              className="h-12 text-left text-base sm:text-sm rounded-xl border-[#DDD9EE]"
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
                          className="flex-1 min-h-[50px] rounded-2xl text-base font-black bg-[#4D3C82] hover:bg-[#3A2C66] text-white whitespace-nowrap shrink-0 gap-2 shadow-[0_10px_24px_-10px_rgba(77,60,130,0.65)]"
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
                            className="min-h-[50px] px-5 rounded-2xl border-[#DDD9EE] hover:bg-[#F3F1FA] text-[#1E1B3A] font-bold text-sm gap-2 whitespace-nowrap shrink-0"
                          >
                            <GoogleIcon className="w-4 h-4 shrink-0" />
                            <span>{t('activate.googleActivateBtn')}</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </motion.form>
                )}
              </div>
            </div>
          </div>

          {/* Sticky Live Student Architectural Pass Column (Desktop) */}
          <aside className="hidden lg:block lg:col-span-5 lg:sticky lg:top-8">
            <LiveStudentPass
              language={language}
              codePreview={verifiedCode || code.trim()}
              isVerified={Boolean(verifiedCode)}
              verifiedAcademicYear={verifiedAcademicYear}
              verifiedGroupName={verifiedGroupName}
              verifiedExpiresAt={verifiedExpiresAt}
              fullName={fullName}
              gender={gender}
              governorate={governorate}
              school={school}
              branchLabel={localizedBranchLabel}
              studyGoal={studyGoal}
              step1Done={step1Done}
              step2Done={step2Done}
              step3Done={step3Done}
            />
          </aside>
        </div>

        <footer className="mt-8 text-center text-xs text-[#5E597D]">
          {t('activate.footerPrefix')}{' '}
          <Link to="/privacy" className="text-[#4D3C82] hover:underline font-bold">
            {t('activate.footerPrivacyLink')}
          </Link>
          .
        </footer>
      </div>
    </div>
  );
}
