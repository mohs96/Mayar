import React, { useMemo, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Users,
  KeyRound,
  BookOpen,
  Database,
  BarChart3,
  Settings,
  ShieldAlert,
  LogOut,
  CheckSquare,
  Activity,
  Bell,
  Bot,
  Calendar as CalendarIcon,
  Sparkles,
  Layers,
  HardDrive,
  Menu,
  X,
  LayoutGrid,
  FileSpreadsheet,
  Cloud,
  Languages,
} from 'lucide-react';
import { cn } from '../components/ui/Button';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { useTranslation } from '../i18n';

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { t } = useTranslation();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const navItems = useMemo(
    () => [
      { icon: BarChart3, label: t('admin.home'), path: '/admin' },
      { icon: CheckSquare, label: t('admin.gradingCenter'), path: '/admin/grading' },
      { icon: Users, label: t('admin.teacherDashboard'), path: '/admin/teacher-dashboard' },
      { icon: Sparkles, label: t('admin.contentStudio'), path: '/admin/content-studio' },
      { icon: Cloud, label: t('admin.educationalFiles'), path: '/admin/files' },
      { icon: BarChart3, label: t('admin.chartsStudio'), path: '/admin/charts-studio' },
      { icon: Languages, label: t('admin.liveTranslate'), path: '/admin/live-translate' },
      { icon: Users, label: t('admin.students'), path: '/admin/students' },
      { icon: KeyRound, label: t('admin.studentCodes'), path: '/admin/students/codes' },
      { icon: FileSpreadsheet, label: t('admin.studentImport'), path: '/admin/students/import' },
      { icon: BookOpen, label: t('admin.curriculum'), path: '/admin/curriculum' },
      { icon: Layers, label: t('admin.curriculumCompletion'), path: '/admin/curriculum-completion' },
      { icon: Database, label: t('admin.questions'), path: '/admin/questions' },
      { icon: CheckSquare, label: t('admin.exams'), path: '/admin/exams' },
      { icon: ShieldAlert, label: t('admin.ministerial'), path: '/admin/ministerial' },
      { icon: BookOpen, label: t('admin.assignments'), path: '/admin/assignments' },
      { icon: CalendarIcon, label: t('admin.calendar'), path: '/admin/calendar' },
      { icon: Bell, label: t('admin.notifications'), path: '/admin/notifications' },
      { icon: Bot, label: t('admin.aiMonitoring'), path: '/admin/ai' },
      { icon: Activity, label: t('admin.academicAnalytics'), path: '/admin/analytics/academic' },
      { icon: Activity, label: t('admin.studentGrowth'), path: '/admin/analytics/students' },
      { icon: BarChart3, label: t('admin.reports'), path: '/admin/reports' },
      { icon: Users, label: t('admin.supervisorsParents'), path: '/admin/supervisors' },
      { icon: HardDrive, label: t('admin.googleDrive'), path: '/admin/integrations/google-sheets' },
      { icon: Activity, label: t('admin.activityLog'), path: '/admin/activity' },
      { icon: Settings, label: t('admin.systemStatus'), path: '/admin/system' },
      { icon: Settings, label: t('admin.settings'), path: '/admin/settings' },
    ],
    [t]
  );

  const primaryBottomItems = useMemo(
    () => [
      { icon: BarChart3, label: t('admin.home'), path: '/admin' },
      { icon: CheckSquare, label: t('admin.gradingShort'), path: '/admin/grading' },
      { icon: Sparkles, label: t('admin.studioShort'), path: '/admin/content-studio' },
      { icon: Users, label: t('admin.studentsShort'), path: '/admin/students' },
    ],
    [t]
  );

  const isRouteActive = (path: string) =>
    location.pathname === path || (path !== '/admin' && location.pathname.startsWith(path));

  const activeLabel = useMemo(() => {
    const sorted = [...navItems].sort((a, b) => b.path.length - a.path.length);
    const match = sorted.find((item) => isRouteActive(item.path));
    return match?.label || t('admin.dashboard');
  }, [location.pathname, navItems, t]);

  const isMoreTabActive =
    isDrawerOpen || !primaryBottomItems.some((item) => isRouteActive(item.path));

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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col fixed inset-y-0 start-0 border-e border-slate-200 bg-slate-900 text-white z-30">
        <div className="p-6 flex items-center gap-3 border-b border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-primary-500 flex items-center justify-center font-bold shrink-0">
            {t('common.brandMonogram')}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold font-cairo truncate">{t('admin.brandTitle')}</h1>
            <p className="text-[11px] text-slate-400 truncate">
              {user?.role === 'teacher' ? t('admin.roleTeacher') : t('admin.roleAdmin')}
            </p>
          </div>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = isRouteActive(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 font-medium text-sm',
                  isActive
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                )}
              >
                <item.icon
                  className={cn('w-5 h-5 shrink-0', isActive ? 'text-white' : 'text-slate-400')}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-medium text-slate-400">{t('common.languageLabel')}</span>
            <LanguageSwitcher className="bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700" />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] flex items-center gap-3 px-4 py-3 text-red-400 font-medium rounded-lg hover:bg-slate-800 hover:text-red-300 transition-colors"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            <span>{t('common.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 pt-safe bg-slate-900 text-white border-b border-slate-800 px-3 flex items-center justify-between gap-2">
        <Link to="/admin" className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-primary-500 text-white font-cairo font-black text-base flex items-center justify-center shrink-0">
            {t('common.brandMonogram')}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-black font-cairo text-white truncate">
                {activeLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate leading-tight">
              {user?.fullName || (user?.role === 'teacher' ? t('admin.teacherDashboard') : t('admin.brandShort'))}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <LanguageSwitcher className="h-9 px-2.5 bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700" />
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label={t('admin.openMenuAria')}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center gap-1.5 text-xs font-bold active:scale-95 transition-all"
          >
            <Menu className="w-5 h-5" />
            <span>{t('nav.sections')}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label={t('common.logout')}
            className="w-11 h-11 rounded-xl bg-slate-800/80 hover:bg-red-950/60 text-red-300 flex items-center justify-center active:scale-95 transition-all"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 md:ms-64 w-full max-w-7xl mx-auto">
        <div className="pt-[4.5rem] pb-24 px-3.5 sm:px-5 md:pt-8 md:pb-8 md:px-8 min-w-0">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom 5-Tab Navigation */}
      <nav
        aria-label={t('nav.adminNavAria')}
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
            <span className="text-[11px] leading-none">{t('nav.menu')}</span>
          </button>
        </div>
      </nav>

      {/* Mobile Full Slide-Over Drawer */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[86vw] max-w-sm h-full bg-slate-900 text-white shadow-2xl flex flex-col me-auto border-e border-slate-800">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-primary-500 text-white font-cairo font-black text-lg flex items-center justify-center shrink-0">
                  {t('common.brandMonogram')}
                </div>
                <div className="min-w-0">
                  <p className="font-bold font-cairo text-white text-sm truncate">
                    {user?.fullName || t('admin.brandControl')}
                  </p>
                  <p className="text-xs text-primary-300 font-semibold truncate">
                    {user?.role === 'teacher' ? t('admin.roleTeacherShort') : t('admin.roleAdmin')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label={t('nav.closeMenu')}
                className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const isActive = isRouteActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setIsDrawerOpen(false)}
                    className={cn(
                      'flex items-center gap-3 px-4 min-h-[48px] rounded-xl text-sm font-semibold transition-colors',
                      isActive
                        ? 'bg-primary-600 text-white font-bold'
                        : 'text-slate-300 hover:bg-slate-800 active:bg-slate-800'
                    )}
                  >
                    <item.icon
                      className={cn(
                        'w-5 h-5 shrink-0',
                        isActive ? 'text-white' : 'text-slate-400'
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="p-3.5 border-t border-slate-800 bg-slate-950/60 pb-safe space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-medium text-slate-400">{t('common.languageLabel')}</span>
                <LanguageSwitcher className="bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-800 border border-red-500/30 text-red-300 font-bold text-sm hover:bg-red-950/50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t('common.logout')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
