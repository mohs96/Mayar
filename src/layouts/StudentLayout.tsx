import React, { useMemo, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Home,
  CheckSquare,
  Bell,
  User as UserIcon,
  LogOut,
  Database,
  Calendar as CalendarIcon,
  Bot,
  Trophy,
  Search,
  AlertTriangle,
  Sparkles,
  Zap,
  Menu,
  X,
  Star,
  LayoutGrid,
  Check,
  Loader2,
  BookMarked,
  BarChart3,
} from 'lucide-react';
import { cn } from '../components/ui/Button';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { useAuth, applyStudentGenderTheme } from '../contexts/AuthContext';
import { NotificationBadge } from '../components/NotificationBadge';
import { getStudentPersona } from '../lib/genderPersona';
import { StudentGender } from '../types';
import { userService } from '../services/userService';

export function StudentLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { refreshUser } = useAuth();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [genderSelection, setGenderSelection] = useState<StudentGender | null>(null);
  const [savingGender, setSavingGender] = useState(false);
  const [genderError, setGenderError] = useState('');

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName),
    [user?.gender, user?.fullName]
  );

  // Full-screen exam or assignment player hides outer mobile shell bars to prevent double headers
  const isFocusedPlayerRoute = /^\/student\/(exam\/[^/]+|assignment\/[^/]+\/play)/.test(
    location.pathname
  );

  const navItems = [
    { icon: Home, label: 'الرئيسية', path: '/student' },
    { icon: Bot, label: 'المعلم الذكي', path: '/student/ai-tutor' },
    { icon: BookOpen, label: 'المنهج', path: '/student/curriculum' },
    { icon: CheckSquare, label: 'الامتحانات', path: '/student/exams' },
    { icon: BookMarked, label: 'الكتب المدرسية', path: '/student/textbooks' },
    { icon: BarChart3, label: 'استوديو الرسوم والمخططات', path: '/student/charts-studio' },
    { icon: Database, label: 'بنك الأسئلة', path: '/student/questions' },
    { icon: Star, label: 'الأسئلة الوزارية', path: '/student/ministerial' },
    { icon: Zap, label: 'قبل الامتحان بـ5 د', path: '/student/flashcards' },
    { icon: Sparkles, label: 'التدريب التكيفي', path: '/student/adaptive-practice' },
    { icon: AlertTriangle, label: 'دفتر أخطائي', path: '/student/mistakes' },
    { icon: BookOpen, label: 'خطتي الدراسية', path: '/student/study-plan' },
    { icon: BookOpen, label: 'الواجبات', path: '/student/assignments' },
    { icon: CalendarIcon, label: 'التقويم', path: '/student/calendar' },
    { icon: Trophy, label: 'الإنجازات', path: '/student/achievements' },
    { icon: Search, label: 'البحث الشامل', path: '/student/search' },
    { icon: Bell, label: 'الإشعارات', path: '/student/notifications' },
    { icon: UserIcon, label: 'حسابي', path: '/student/profile' },
  ];

  const primaryBottomItems = [
    { icon: Home, label: 'الرئيسية', path: '/student' },
    { icon: BookOpen, label: 'المنهج', path: '/student/curriculum' },
    { icon: CheckSquare, label: 'الامتحانات', path: '/student/exams' },
    { icon: Bot, label: 'المعلم الذكي', path: '/student/ai-tutor' },
  ];

  const isRouteActive = (path: string) =>
    location.pathname === path || (path !== '/student' && location.pathname.startsWith(path));

  const isMoreTabActive =
    isDrawerOpen ||
    !primaryBottomItems.some((item) => isRouteActive(item.path));

  const handleLogout = async () => {
    try {
      setIsDrawerOpen(false);
      await signOut(auth);
      logout();
      navigate('/login');
    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  const needsGenderOnboarding =
    Boolean(user) &&
    user?.role === 'student' &&
    user?.isActive === true &&
    !user?.gender;

  const handlePickOnboardingGender = (g: StudentGender) => {
    setGenderSelection(g);
    setGenderError('');
    applyStudentGenderTheme('student', g);
  };

  const handleSaveOnboardingGender = async () => {
    if (!genderSelection || savingGender) return;
    setSavingGender(true);
    setGenderError('');
    try {
      await userService.saveMyGenderPreference(genderSelection, user?.fullName);
      applyStudentGenderTheme('student', genderSelection);
      await refreshUser();
    } catch (err: any) {
      setGenderError(err?.message || 'تعذر حفظ الاختيار، يرجى المحاولة مرة أخرى.');
    } finally {
      setSavingGender(false);
    }
  };

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col md:flex-row overflow-x-hidden transition-colors duration-300',
        persona.shellBgClass
      )}
    >
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col fixed inset-y-0 right-0 border-l border-slate-200 bg-white z-30">
        <div className="p-5 flex flex-col items-center justify-center border-b border-slate-100 gap-1">
          <h1 className="text-2xl font-black text-primary-600 font-cairo tracking-tight">مِعيار</h1>
          <span className="text-[11px] font-bold text-primary-700 bg-primary-50 border border-primary-100 px-2.5 py-0.5 rounded-md">
            {persona.roleLabel}
          </span>
        </div>

        <nav className="flex-1 px-3.5 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = isRouteActive(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-200 font-medium text-sm relative',
                  isActive
                    ? 'bg-primary-50 text-primary-700 font-bold border border-primary-100'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                )}
              >
                <div className="relative shrink-0">
                  <item.icon
                    className={cn('w-4 h-4', isActive ? 'text-primary-600' : 'text-slate-400')}
                  />
                  {item.path === '/student/notifications' && (
                    <NotificationBadge className="-top-2 -right-2 border-2 border-white" />
                  )}
                </div>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-2">
          <Link
            to="/student/profile"
            className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 hover:border-primary-200 transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-primary-100 text-primary-700 font-bold text-xs flex items-center justify-center shrink-0">
              {user?.fullName?.trim()?.charAt(0) || 'م'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate">
                {user?.fullName || 'حسابي'}
              </p>
              <p className="text-[10px] text-slate-500 truncate">
                {user?.studentCode || persona.roleLabel}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-red-600 font-medium text-sm rounded-xl hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Header (hidden during focused exam/assignment player) */}
      {!isFocusedPlayerRoute && (
        <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 pt-safe bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 flex items-center justify-between gap-2">
          <Link to="/student" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-600 text-white font-cairo font-black text-base flex items-center justify-center shrink-0 shadow-xs">
              م
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-base font-black font-cairo text-slate-900 leading-none">
                  مِعيار
                </span>
                <span className="text-[10px] font-bold text-primary-700 bg-primary-50 border border-primary-100 px-1.5 py-0.5 rounded leading-none whitespace-nowrap">
                  {persona.isFemale ? 'طالبة' : 'طالب'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                {user?.fullName || 'السادس العلمي'}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-1 shrink-0">
            <Link
              to="/student/search"
              aria-label="البحث الشامل"
              className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors"
            >
              <Search className="w-5 h-5" />
            </Link>
            <Link
              to="/student/notifications"
              aria-label="الإشعارات"
              className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors relative"
            >
              <div className="relative">
                <Bell className="w-5 h-5" />
                <NotificationBadge className="-top-1.5 -right-1.5 border-2 border-white" />
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="فتح القائمة الكاملة"
              className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-800 bg-slate-100/80 hover:bg-slate-200 active:scale-95 transition-all"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 md:mr-64 w-full max-w-7xl mx-auto">
        <div
          className={cn(
            isFocusedPlayerRoute
              ? 'p-0'
              : 'pt-[4.25rem] pb-24 px-3.5 sm:px-5 md:pt-8 md:pb-8 md:px-8'
          )}
        >
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom 5-Tab Navigation */}
      {!isFocusedPlayerRoute && (
        <nav
          aria-label="التنقل الرئيسي"
          className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe z-40"
        >
          <div className="grid grid-cols-5 h-16">
            {primaryBottomItems.map((item) => {
              const isActive = isRouteActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsDrawerOpen(false)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors relative',
                    isActive ? 'text-primary-600 font-bold' : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  {isActive && (
                    <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-primary-600" />
                  )}
                  <item.icon className="w-5 h-5" />
                  <span className="text-[11px] leading-none truncate max-w-[90%]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              className={cn(
                'flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors relative',
                isMoreTabActive ? 'text-primary-600 font-bold' : 'text-slate-500 hover:text-slate-800'
              )}
            >
              {isMoreTabActive && (
                <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-primary-600" />
              )}
              <LayoutGrid className="w-5 h-5" />
              <span className="text-[11px] leading-none">القائمة</span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile Full Drawer Sheet */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[86vw] max-w-sm h-full bg-white shadow-2xl flex flex-col mr-auto border-r border-slate-200">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-primary-50/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-primary-600 text-white font-cairo font-black text-lg flex items-center justify-center shrink-0">
                  {user?.fullName?.trim()?.charAt(0) || 'م'}
                </div>
                <div className="min-w-0">
                  <p className="font-bold font-cairo text-slate-900 text-sm truncate">
                    {user?.fullName || 'طالب مِعيار'}
                  </p>
                  <p className="text-xs text-primary-700 font-semibold truncate">
                    {persona.roleLabel}
                  </p>
                  {(user?.governorate || user?.school) && (
                    <p className="text-[11px] text-slate-500 truncate">
                      {[user?.governorate, user?.school].filter(Boolean).join(' • ')}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="إغلاق القائمة"
                className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {navItems.map((item) => {
                const isActive = isRouteActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setIsDrawerOpen(false)}
                    className={cn(
                      'flex items-center justify-between gap-3 px-4 min-h-[48px] rounded-xl text-sm font-semibold transition-colors',
                      isActive
                        ? 'bg-primary-50 text-primary-700 border border-primary-200 font-bold'
                        : 'text-slate-700 hover:bg-slate-50 active:bg-slate-100'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon
                        className={cn(
                          'w-5 h-5 shrink-0',
                          isActive ? 'text-primary-600' : 'text-slate-400'
                        )}
                      />
                      <span>{item.label}</span>
                    </div>
                    {item.path === '/student/notifications' && (
                      <NotificationBadge className="static translate-x-0 translate-y-0" />
                    )}
                  </Link>
                );
              })}
            </div>

            <div className="p-3.5 border-t border-slate-100 bg-slate-50/70 pb-safe">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl bg-white border border-red-200 text-red-600 font-bold text-sm hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-Time Gender Selection Modal (for previously activated students missing gender) */}
      {needsGenderOnboarding && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-5 font-cairo">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-primary-50 text-primary-600 flex items-center justify-center mx-auto font-black text-xl border border-primary-100">
                م
              </div>
              <h2 className="text-xl font-black text-slate-900">
                تخصيص ألوان وأسلوب المنصة
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-tajawal">
                اختر صفتك ليقوم نظام مِعيار بتخصيص لوحة الألوان وطريقة الخطاب داخل المنصة تلقائياً:
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handlePickOnboardingGender('male')}
                className={cn(
                  'min-h-[112px] p-4 rounded-2xl border-2 text-right transition-all flex flex-col justify-between gap-2',
                  genderSelection === 'male'
                    ? 'border-[#1d4ed8] bg-[#eff6ff] shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                )}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="w-4 h-4 rounded-full bg-[#1d4ed8] ring-4 ring-[#dbeafe]" />
                  {genderSelection === 'male' && (
                    <Check className="w-4 h-4 text-[#1d4ed8]" />
                  )}
                </div>
                <div>
                  <div className="font-black text-base text-slate-900">طالب (ذكر)</div>
                  <div className="text-[11px] text-slate-600 font-tajawal mt-0.5">
                    أزرق كحلي وأسلوب موجّه للطلاب
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handlePickOnboardingGender('female')}
                className={cn(
                  'min-h-[112px] p-4 rounded-2xl border-2 text-right transition-all flex flex-col justify-between gap-2',
                  genderSelection === 'female'
                    ? 'border-[#be185d] bg-[#fdf2f8] shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                )}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="w-4 h-4 rounded-full bg-[#be185d] ring-4 ring-[#fce7f3]" />
                  {genderSelection === 'female' && (
                    <Check className="w-4 h-4 text-[#be185d]" />
                  )}
                </div>
                <div>
                  <div className="font-black text-base text-slate-900">طالبة (أنثى)</div>
                  <div className="text-[11px] text-slate-600 font-tajawal mt-0.5">
                    وردي برغندي وأسلوب موجّه للطالبات
                  </div>
                </div>
              </button>
            </div>

            {genderError && (
              <p className="text-xs font-bold text-rose-600 text-center">{genderError}</p>
            )}

            <button
              type="button"
              disabled={!genderSelection || savingGender}
              onClick={handleSaveOnboardingGender}
              className="w-full min-h-[48px] rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              {savingGender ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري حفظ التخصيص...
                </>
              ) : (
                'اعتماد التخصيص والدخول للمنصة'
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
