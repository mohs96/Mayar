import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button, cn } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuthStore } from '../../store/authStore';
import { useAuth, applyStudentGenderTheme } from '../../contexts/AuthContext';
import { parentService } from '../../services/parentService';
import { userService } from '../../services/userService';
import { getStudentPersona } from '../../lib/genderPersona';
import { StudentGender } from '../../types';
import {
  User as UserIcon,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  UserCheck,
  UserX,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
  Save,
} from 'lucide-react';

import { useTranslation } from '../../i18n';

export function StudentProfile() {
  const { user } = useAuthStore();
  const { refreshUser } = useAuth();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';

  const RELATIONSHIP_LABELS: Record<string, string> = useMemo(
    () => ({
      father: isEn ? 'Father' : 'الأب',
      mother: isEn ? 'Mother' : 'الأم',
      guardian: isEn ? 'Guardian' : 'ولي الأمر',
    }),
    [isEn]
  );

  const STATUS_LABELS: Record<string, { label: string; cls: string }> = useMemo(
    () => ({
      active: { label: isEn ? 'Linked & Active' : 'مرتبط ومفعل', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
      pending_student_consent: { label: isEn ? 'Awaiting your consent' : 'بانتظار موافقتك', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
      rejected: { label: isEn ? 'Rejected' : 'مرفوض', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
      revoked: { label: isEn ? 'Revoked' : 'ملغي', cls: 'bg-red-50 text-red-700 border-red-200' },
    }),
    [isEn]
  );

  const [invites, setInvites] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [maxParents, setMaxParents] = useState(3);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Editable persistent profile fields stored in Firestore users/{uid}
  const [displayName, setDisplayName] = useState(user?.fullName || '');
  const [gender, setGender] = useState<StudentGender>(
    user?.gender === 'female' ? 'female' : 'male'
  );
  const [school, setSchool] = useState(user?.school || '');
  const [className, setClassName] = useState((user as any)?.className || '');
  const [grade, setGrade] = useState((user as any)?.grade || (user as any)?.academicYear || '');
  const [studyGoal, setStudyGoal] = useState(user?.studyGoal || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [loginCount, setLoginCount] = useState<number | undefined>(user?.loginCount);
  const [lastLoginAt, setLastLoginAt] = useState<string | undefined>(user?.lastLoginAt);

  const persona = useMemo(
    () => getStudentPersona(gender, displayName || user?.fullName, language),
    [gender, displayName, user?.fullName, language]
  );

  const loadData = async () => {
    try {
      setError('');
      const [res, firestoreProfile] = await Promise.all([
        parentService.getStudentInvitesAndLinks(),
        user?.uid ? userService.getUserProfile(user.uid).catch(() => null) : Promise.resolve(null),
      ]);
      setInvites(res.invites || []);
      setLinks(res.links || []);
      setMaxParents(res.maxParentsPerStudent || 3);

      if (firestoreProfile) {
        setDisplayName(firestoreProfile.displayName || user?.fullName || '');
        if (firestoreProfile.gender === 'male' || firestoreProfile.gender === 'female') {
          setGender(firestoreProfile.gender);
        }
        setSchool(firestoreProfile.school || user?.school || '');
        setClassName(firestoreProfile.className || (user as any)?.className || '');
        setGrade(firestoreProfile.grade || (user as any)?.grade || '');
        setStudyGoal(firestoreProfile.studyGoal || '');
        setLoginCount(firestoreProfile.loginCount);
        setLastLoginAt(firestoreProfile.lastLoginAt);
      }
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to load profile data.' : 'تعذر تحميل بيانات الملف الشخصي.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      setDisplayName(user.fullName || '');
      if (user.gender === 'male' || user.gender === 'female') {
        setGender(user.gender);
      }
      setSchool(user.school || '');
      setClassName((user as any).className || '');
      setGrade((user as any).grade || (user as any).academicYear || '');
      setStudyGoal(user.studyGoal || '');
      loadData();
    }
  }, [user?.uid]);

  const handleSelectGender = (selected: StudentGender) => {
    setGender(selected);
    applyStudentGenderTheme('student', selected);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    setSavingProfile(true);
    setError('');
    setMessage('');

    try {
      const saved = await userService.updateMyProfile(
        user.uid,
        {
          displayName,
          gender,
          school,
          className,
          grade,
          studyGoal,
        },
        {
          syncStudentDoc: user.role === 'student',
          fallbackEmail: user.email,
          fallbackRole: user.role,
          photoURL: user.photoURL,
        }
      );

      setDisplayName(saved.displayName);
      if (saved.gender === 'male' || saved.gender === 'female') {
        setGender(saved.gender);
        applyStudentGenderTheme('student', saved.gender);
      }
      setSchool(saved.school || '');
      setClassName(saved.className || '');
      setGrade(saved.grade || '');
      setStudyGoal(saved.studyGoal || '');
      await refreshUser();
      setMessage(isEn ? 'Profile details and theme preferences saved successfully.' : 'تم حفظ بيانات ملفك الشخصي وتخصيص الألوان بنجاح.');
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Failed to save changes. Please try again.' : 'تعذر حفظ التغييرات. يرجى المحاولة مرة أخرى.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleGenerateCode = async () => {
    setGenerating(true);
    setError('');
    setMessage('');
    try {
      const res = await parentService.generateInviteCode();
      setMessage(
        isEn
          ? `New invite code generated: ${res.invite.code}`
          : `تم إصدار رمز الربط الجديد: ${res.invite.code}`
      );
      await loadData();
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to generate invite code.' : 'تعذر إنشاء رمز الربط.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleConsent = async (linkId: string, action: 'approve' | 'reject' | 'revoke') => {
    setActingId(linkId);
    setError('');
    setMessage('');
    try {
      await parentService.updateLinkConsent(linkId, action);
      setMessage(
        action === 'approve'
          ? isEn
            ? 'Parent account linked successfully.'
            : 'تمت الموافقة على ربط حساب ولي الأمر بنجاح.'
          : action === 'reject'
            ? isEn
              ? 'Link request rejected.'
              : 'تم رفض طلب الربط.'
            : isEn
              ? 'Parent account link revoked.'
              : 'تم إلغاء ربط حساب ولي الأمر.'
      );
      await loadData();
    } catch (err: any) {
      setError(err.message || (isEn ? 'Failed to perform action.' : 'تعذر تنفيذ الإجراء.'));
    } finally {
      setActingId(null);
    }
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const activeLinks = links.filter((l) => l.status === 'active');
  const pendingLinks = links.filter((l) => l.status === 'pending_student_consent');
  const historyLinks = links.filter((l) => l.status === 'revoked' || l.status === 'rejected');
  const latestInvite = invites[0];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.fullName}
              className="w-14 h-14 rounded-2xl border border-slate-200 object-cover shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-primary-50 text-primary-600 flex items-center justify-center shrink-0">
              <UserIcon className="w-7 h-7" />
            </div>
          )}
          <div>
            <h1 className="text-xl sm:text-2xl font-bold font-cairo text-slate-900">
              {isEn ? 'Profile & Privacy' : 'حسابي والخصوصية'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{persona.profileSubtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
            {user?.authProvider === 'google.com'
              ? isEn ? 'Verified with Google' : 'موثّق بحساب Google'
              : isEn ? 'Active Account' : 'حساب مفعل'}
          </span>
          {user?.studentCode && (
            <span
              dir="ltr"
              className="px-3 py-1.5 rounded-lg bg-primary-50 text-primary-800 border border-primary-200 font-mono font-bold"
            >
              {user.studentCode}
            </span>
          )}
          {typeof loginCount === 'number' && loginCount > 0 && (
            <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-medium tabular-nums">
              {isEn ? `Sign-ins: ${loginCount}` : `مرات الدخول: ${loginCount}`}
            </span>
          )}
        </div>
      </div>

      {/* Editable Persistent Profile */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg font-cairo">
            {isEn
              ? 'Student Details & Theme'
              : persona.isFemale ? 'بيانات الطالبة وتخصيص المنصة' : 'بيانات الطالب وتخصيص المنصة'}
          </CardTitle>
          <CardDescription>
            {isEn
              ? 'Your changes are saved directly to the database across all sessions.'
              : 'يتم حفظ تعديلاتك مباشرة في قاعدة البيانات وتظهر عبر كافة جلساتك.'}
            {lastLoginAt
              ? ` • ${isEn ? 'Last sign-in' : 'آخر تسجيل دخول'}: ${new Date(lastLoginAt).toLocaleString(dateLocale)}`
              : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-5">
            {/* Gender Theme & Tone Switcher */}
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-slate-700">
                {isEn ? 'Platform Style & Theme Color' : 'أسلوب المنصة ولون الواجهة'}
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleSelectGender('male')}
                  className={cn(
                    'min-h-[60px] p-3.5 rounded-xl border-2 text-start transition-all flex items-center justify-between gap-2',
                    gender === 'male'
                      ? 'border-[#1d4ed8] bg-[#eff6ff] shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  )}
                >
                  <div>
                    <div className="font-bold text-sm text-slate-900">{isEn ? 'Male Student' : 'طالب (ذكر)'}</div>
                    <div className="text-[11px] text-slate-500">{isEn ? 'Royal blue theme' : 'واجهة كحلية وخطاب للطلاب'}</div>
                  </div>
                  <span className="w-4 h-4 rounded-full bg-[#1d4ed8] ring-4 ring-[#dbeafe] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectGender('female')}
                  className={cn(
                    'min-h-[60px] p-3.5 rounded-xl border-2 text-start transition-all flex items-center justify-between gap-2',
                    gender === 'female'
                      ? 'border-[#be185d] bg-[#fdf2f8] shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  )}
                >
                  <div>
                    <div className="font-bold text-sm text-slate-900">{isEn ? 'Female Student' : 'طالبة (أنثى)'}</div>
                    <div className="text-[11px] text-slate-500">{isEn ? 'Rose theme' : 'واجهة وردية وخطاب للطالبات'}</div>
                  </div>
                  <span className="w-4 h-4 rounded-full bg-[#be185d] ring-4 ring-[#fce7f3] shrink-0" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={isEn ? 'Full Name' : 'الاسم الكامل'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={120}
                className="h-12 text-base sm:text-sm"
                required
              />
              <Input
                label={isEn ? 'Email Address' : 'البريد الإلكتروني'}
                value={user?.email || ''}
                disabled
                dir="ltr"
                className="h-12 text-left bg-slate-50 text-slate-500 text-base sm:text-sm"
              />
              <Input
                label={isEn ? 'School / High School' : 'المدرسة / الإعدادية'}
                placeholder={isEn ? 'e.g. Distinguished Secondary School' : 'مثال: ثانوية المتميزين'}
                value={school}
                onChange={(e) => setSchool(e.target.value)}
                maxLength={200}
                className="h-12 text-base sm:text-sm"
              />
              <Input
                label={isEn ? 'Grade / Track' : 'المرحلة / الصف'}
                placeholder={isEn ? 'e.g. 6th Preparatory Scientific' : 'مثال: السادس الإعدادي العلمي'}
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                maxLength={80}
                className="h-12 text-base sm:text-sm"
              />
              <Input
                label={isEn ? 'Section / Group' : 'الشعبة / المجموعة'}
                placeholder={isEn ? 'e.g. A' : 'مثال: أ'}
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                maxLength={100}
                className="h-12 text-base sm:text-sm"
              />
              <Input
                label={isEn ? 'Study Goal' : 'الهدف الدراسي'}
                placeholder={isEn ? 'e.g. Score 100 in the ministerial exam' : 'مثال: الحصول على 100 في الوزاري'}
                value={studyGoal}
                onChange={(e) => setStudyGoal(e.target.value)}
                maxLength={500}
                className="h-12 text-base sm:text-sm"
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={savingProfile}
                className="w-full sm:w-auto min-h-[46px] h-11.5 gap-2 font-bold"
              >
                {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {isEn ? 'Save Details & Theme' : 'حفظ البيانات والتخصيص'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Parent Invite Code Generator */}
      <Card className="border-slate-200">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-cairo flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-primary-600" />
                {isEn ? 'Parent Link Verification Code' : 'رمز التحقق لربط ولي الأمر'}
              </CardTitle>
              <CardDescription className="mt-1">
                {isEn
                  ? `Generate a temporary code (valid for 48 hours) and share it with your parent to enter in the parent portal, then approve the request. Max: ${maxParents} accounts.`
                  : `أنشئ رمزاً مؤقتاً (صالح لمدة 48 ساعة) وأرسله لولي أمرك لإدخاله في بوابة ولي الأمر، ثم وافق على الطلب. الحد الأقصى: ${maxParents} حسابات.`}
              </CardDescription>
            </div>
            <Button
              onClick={handleGenerateCode}
              disabled={generating || activeLinks.length >= maxParents}
              className="gap-2 shrink-0"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              {isEn ? 'Generate New Code' : 'إصدار رمز ربط جديد'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
            </div>
          ) : latestInvite ? (
            <div className="p-5 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-300 mb-1">{isEn ? 'Active Link Code' : 'رمز الربط النشط حالياً'}</p>
                <div className="text-3xl font-mono font-bold tracking-widest tabular-nums text-emerald-300" dir="ltr">
                  {latestInvite.code}
                </div>
                <p className="text-xs text-slate-400 mt-2 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  {isEn ? 'Expires:' : 'ينتهي في:'} {new Date(latestInvite.expiresAt).toLocaleString(dateLocale)}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => handleCopy(latestInvite.code)}
                className="bg-white/10 border-white/20 text-white hover:bg-white/20 gap-2"
              >
                {copiedCode === latestInvite.code ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedCode === latestInvite.code
                  ? isEn ? 'Copied' : 'تم النسخ'
                  : isEn ? 'Copy Code' : 'نسخ الرمز'}
              </Button>
            </div>
          ) : (
            <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-sm text-slate-600">
              {isEn
                ? 'No active link code yet. Click "Generate New Code" to share it with your parent.'
                : 'لا يوجد رمز ربط نشط حالياً. اضغط على «إصدار رمز ربط جديد» لمشاركته مع ولي أمرك.'}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pending Consent Requests */}
      {pendingLinks.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg font-cairo text-amber-900">
              {isEn
                ? `Link Requests Awaiting Approval (${pendingLinks.length})`
                : `طلبات ارتباط بانتظار موافقتك (${pendingLinks.length})`}
            </CardTitle>
            <CardDescription>
              {isEn
                ? 'No parent can view your grades or reports before your explicit approval.'
                : 'لن يتمكن أي ولي أمر من رؤية درجاتك أو تقاريرك قبل موافقتك الصريحة.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingLinks.map((link) => (
              <div
                key={link.id}
                className="p-4 bg-white rounded-xl border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="font-bold text-slate-900">{link.parentName}</p>
                  <p className="text-xs text-slate-500 mt-0.5" dir="ltr">
                    {link.parentEmail} • {isEn ? 'Relationship:' : 'صلة القرابة:'} {RELATIONSHIP_LABELS[link.relationship] || link.relationship}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => handleConsent(link.id, 'approve')}
                    disabled={actingId === link.id}
                    className="gap-1.5 bg-emerald-600 hover:bg-emerald-700"
                  >
                    <UserCheck className="w-4 h-4" />
                    {isEn ? 'Approve & Link' : 'موافقة وتفعيل'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleConsent(link.id, 'reject')}
                    disabled={actingId === link.id}
                    className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50"
                  >
                    <UserX className="w-4 h-4" />
                    {isEn ? 'Reject' : 'رفض'}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Active Linked Parents */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg font-cairo">
            {isEn
              ? `Linked Parents (${activeLinks.length} / ${maxParents})`
              : `أولياء الأمور المرتبطون (${activeLinks.length} / ${maxParents})`}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {activeLinks.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              {isEn ? 'No parent account is currently linked to your profile.' : 'لا يوجد حساب ولي أمر مرتبط بحسابك حالياً.'}
            </p>
          ) : (
            activeLinks.map((link) => (
              <div
                key={link.id}
                className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{link.parentName}</span>
                    <span className="text-xs px-2 py-0.5 rounded-md border bg-emerald-50 text-emerald-700 border-emerald-200 font-medium">
                      {RELATIONSHIP_LABELS[link.relationship] || (isEn ? 'Guardian' : 'ولي الأمر')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {link.parentEmail} • {isEn ? 'Active since:' : 'مفعل منذ:'}{' '}
                    {link.studentConsentedAt ? new Date(link.studentConsentedAt).toLocaleDateString(dateLocale) : '—'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleConsent(link.id, 'revoke')}
                  disabled={actingId === link.id}
                  className="text-red-600 border-red-200 hover:bg-red-50 gap-1.5"
                >
                  <UserX className="w-4 h-4" />
                  {isEn ? 'Unlink' : 'إلغاء الربط'}
                </Button>
              </div>
            ))
          )}

          {historyLinks.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold text-slate-400">{isEn ? 'Previous Requests' : 'سجل الطلبات السابقة'}</p>
              {historyLinks.map((link) => {
                const st = STATUS_LABELS[link.status] || { label: link.status, cls: 'bg-slate-100 text-slate-600' };
                return (
                  <div key={link.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-50">
                    <span className="text-slate-700 font-medium">
                      {link.parentName} ({link.parentEmail})
                    </span>
                    <span className={`px-2 py-0.5 rounded border ${st.cls}`}>{st.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs sm:text-sm text-slate-600">
          {isEn
            ? 'Your data is stored under strict security and encryption standards with your full consent before sharing reports.'
            : 'تُحفظ بياناتك وفق أعلى معايير الأمان والتشفير وبموافقتك الكاملة على مشاركة التقارير.'}
        </div>
        <Link
          to="/privacy"
          className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-900 whitespace-nowrap shrink-0"
        >
          {isEn ? 'View Official Privacy Policy' : 'الاطلاع على وثيقة سياسة الخصوصية الرسمية'}
        </Link>
      </div>
    </div>
  );
}
