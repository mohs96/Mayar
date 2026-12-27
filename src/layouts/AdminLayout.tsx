import React, { useMemo, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Users,
  UsersRound,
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
  BrainCircuit,
  ChevronDown,
  CreditCard,
} from 'lucide-react';
import { cn } from '../components/ui/Button';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { PortalBrandMark } from '../components/auth/authPortalHelpers';
import { useTranslation } from '../i18n';
import { UserRole } from '../types';

interface NavItem {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  path: string;
  roles: UserRole[];
  section: 'core' | 'teaching' | 'content' | 'admin' | 'archive';
}

interface BottomTabItem {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  path: string;
}

const ADMIN_ONLY: UserRole[] = ['admin', 'super_admin'];
const TEACHER_AND_ADMIN: UserRole[] = ['teacher', 'admin', 'super_admin'];
const TEACHING_AND_EDITORIAL: UserRole[] = ['teacher', 'editor', 'admin', 'super_admin'];
const EDITORIAL_AND_ADMIN: UserRole[] = ['editor', 'admin', 'super_admin'];

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { t, language } = useTranslation();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);

  const role = user?.role;
  const isEn = language === 'en';

  const roleHomePath =
    role === 'teacher'
      ? '/admin/teacher-dashboard'
      : role === 'editor'
        ? '/admin/content-studio'
        : '/admin';

  const roleBadge = useMemo(() => {
    if (role === 'teacher') {
      return {
        label: isEn ? 'Teacher' : 'الأستاذ',
        pillClass: 'bg-[#8B85C9]/20 border-[#8B85C9]/40 text-[#E6E3FA]',
      };
    }
    if (role === 'editor') {
      return {
        label: isEn ? 'Content Editor' : 'محرر المحتوى',
        pillClass: 'bg-[#8B85C9]/20 border-[#8B85C9]/40 text-[#E6E3FA]',
      };
    }
    if (role === 'admin' || role === 'super_admin') {
      return {
        label: isEn ? 'Platform Admin' : 'إدارة المنصة',
        pillClass: 'bg-[#F0B775]/18 border-[#F0B775]/50 text-[#FDE4C4]',
      };
    }
    return {
      label: isEn ? 'Staff' : 'الكادر',
      pillClass: 'bg-white/10 border-white/20 text-[#DDD8F3]',
    };
  }, [role, isEn]);

  const allNavItems: NavItem[] = useMemo(
    () => [
      // Core
      {
        icon: BarChart3,
        label: t('admin.home'),
        path: '/admin',
        roles: ADMIN_ONLY,
        section: 'core',
      },
      {
        icon: Users,
        label: t('admin.teacherDashboard'),
        path: '/admin/teacher-dashboard',
        roles: TEACHER_AND_ADMIN,
        section: 'core',
      },

      // Teaching & Classroom
      {
        icon: UsersRound,
        label: isEn ? 'Groups' : 'المجاميع',
        path: '/admin/groups',
        roles: TEACHER_AND_ADMIN,
        section: 'teaching',
      },
      {
        icon: Users,
        label: t('admin.students'),
        path: '/admin/students',
        roles: TEACHER_AND_ADMIN,
        section: 'teaching',
      },
      {
        icon: CheckSquare,
        label: t('admin.exams'),
        path: '/admin/exams',
        roles: TEACHING_AND_EDITORIAL,
        section: 'teaching',
      },
      {
        icon: BookOpen,
        label: t('admin.assignments'),
        path: '/admin/assignments',
        roles: TEACHING_AND_EDITORIAL,
        section: 'teaching',
      },
      {
        icon: CalendarIcon,
        label: t('admin.calendar'),
        path: '/admin/calendar',
        roles: TEACHING_AND_EDITORIAL,
        section: 'teaching',
      },
      {
        icon: Bell,
        label: t('admin.notifications'),
        path: '/admin/notifications',
        roles: TEACHING_AND_EDITORIAL,
        section: 'teaching',
      },

      // Curriculum & Content (Single Clear 3-Step Workflow)
      {
        icon: Cloud,
        label: isEn ? '1. Files & Books Library' : '1. مكتبة الملفات والكتب',
        path: '/admin/educational-files',
        roles: TEACHING_AND_EDITORIAL,
        section: 'content',
      },
      {
        icon: Sparkles,
        label: isEn ? '2. Curriculum & Solutions Studio' : '2. استوديو المنهج والحلول',
        path: '/admin/curriculum-studio',
        roles: TEACHER_AND_ADMIN,
        section: 'content',
      },
      {
        icon: BookOpen,
        label: isEn ? '3. Curriculum & Exercises' : '3. إدارة المنهج والتمارين',
        path: '/admin/curriculum',
        roles: TEACHING_AND_EDITORIAL,
        section: 'content',
      },
      {
        icon: Database,
        label: t('admin.questions'),
        path: '/admin/questions',
        roles: TEACHING_AND_EDITORIAL,
        section: 'content',
      },
      {
        icon: ShieldAlert,
        label: t('admin.ministerial'),
        path: '/admin/ministerial',
        roles: EDITORIAL_AND_ADMIN,
        section: 'content',
      },

      // Extra / Legacy / Beta Tools (Collapsed Archive)
      {
        icon: BrainCircuit,
        label: isEn ? 'Miyar Cortex (Beta)' : 'نواة مِعيار العصبية',
        path: '/admin/cortex',
        roles: TEACHER_AND_ADMIN,
        section: 'archive',
      },
      {
        icon: CheckSquare,
        label: t('admin.gradingCenter'),
        path: '/admin/grading',
        roles: TEACHER_AND_ADMIN,
        section: 'archive',
      },
      {
        icon: Layers,
        label: t('admin.curriculumCompletion'),
        path: '/admin/curriculum-completion',
        roles: EDITORIAL_AND_ADMIN,
        section: 'archive',
      },
      {
        icon: Sparkles,
        label: t('admin.contentStudio'),
        path: '/admin/content-studio',
        roles: TEACHING_AND_EDITORIAL,
        section: 'archive',
      },
      {
        icon: BarChart3,
        label: t('admin.chartsStudio'),
        path: '/admin/charts-studio',
        roles: TEACHING_AND_EDITORIAL,
        section: 'archive',
      },
      {
        icon: Languages,
        label: t('admin.liveTranslate'),
        path: '/admin/live-translate',
        roles: TEACHING_AND_EDITORIAL,
        section: 'archive',
      },

      // Admin-Only Platform Operations & Infrastructure
      {
        icon: CreditCard,
        label: isEn ? 'Subscriptions & Payments' : 'الاشتراكات والأكواد والمدفوعات',
        path: '/admin/subscriptions',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: KeyRound,
        label: t('admin.studentCodes'),
        path: '/admin/students/codes',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: FileSpreadsheet,
        label: t('admin.studentImport'),
        path: '/admin/students/import',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Activity,
        label: t('admin.academicAnalytics'),
        path: '/admin/analytics/academic',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Activity,
        label: t('admin.studentGrowth'),
        path: '/admin/analytics/students',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: BarChart3,
        label: t('admin.reports'),
        path: '/admin/reports',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Bot,
        label: t('admin.aiMonitoring'),
        path: '/admin/ai',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Users,
        label: t('admin.supervisorsParents'),
        path: '/admin/supervisors',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: HardDrive,
        label: t('admin.googleDrive'),
        path: '/admin/integrations/google-sheets',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Activity,
        label: t('admin.activityLog'),
        path: '/admin/activity',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Settings,
        label: t('admin.systemStatus'),
        path: '/admin/system',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
      {
        icon: Settings,
        label: t('admin.settings'),
        path: '/admin/settings',
        roles: ADMIN_ONLY,
        section: 'admin',
      },
    ],
    [t, isEn]
  );

  // Strictly filter sidebar items to the active role (never leak admin items by default)
  const navItems = useMemo(() => {
    if (!role) return [];
    return allNavItems.filter((item) => item.roles.includes(role));
  }, [allNavItems, role]);

  const groupedSections = useMemo(() => {
    const sections: { key: NavItem['section']; title: string; items: NavItem[] }[] = [
      { key: 'core', title: isEn ? 'Overview' : 'الرئيسية', items: [] },
      { key: 'teaching', title: isEn ? 'Classroom' : 'التدريس والطلاب', items: [] },
      { key: 'content', title: isEn ? 'Curriculum & Studio' : 'المنهج والمحتوى', items: [] },
      { key: 'admin', title: isEn ? 'Platform Admin' : 'إدارة النظام', items: [] },
      { key: 'archive', title: isEn ? 'Extra Tools / Archive' : 'أدوات إضافية / الأرشيف', items: [] },
    ];
    for (const item of navItems) {
      const target = sections.find((s) => s.key === item.section);
      if (target) target.items.push(item);
    }
    return sections.filter((s) => s.items.length > 0);
  }, [navItems, isEn]);

  const primaryBottomItems: BottomTabItem[] = useMemo(() => {
    if (role === 'teacher') {
      return [
        { icon: Users, label: isEn ? 'Dashboard' : 'الأستاذ', path: '/admin/teacher-dashboard' },
        { icon: CheckSquare, label: t('admin.gradingShort'), path: '/admin/grading' },
        { icon: UsersRound, label: isEn ? 'Groups' : 'المجاميع', path: '/admin/groups' },
        { icon: Database, label: isEn ? 'Questions' : 'الأسئلة', path: '/admin/questions' },
      ];
    }
    if (role === 'editor') {
      return [
        { icon: Sparkles, label: t('admin.studioShort'), path: '/admin/content-studio' },
        { icon: BookOpen, label: isEn ? 'Curriculum' : 'المنهج', path: '/admin/curriculum' },
        { icon: Database, label: isEn ? 'Questions' : 'الأسئلة', path: '/admin/questions' },
        { icon: Cloud, label: isEn ? 'Files' : 'الملفات', path: '/admin/files' },
      ];
    }
    return [
      { icon: BarChart3, label: t('admin.home'), path: '/admin' },
      { icon: CheckSquare, label: t('admin.gradingShort'), path: '/admin/grading' },
      { icon: Sparkles, label: t('admin.studioShort'), path: '/admin/content-studio' },
      { icon: Users, label: t('admin.studentsShort'), path: '/admin/students' },
    ];
  }, [role, t, isEn]);

  const isRouteActive = (path: string) => {
    if (path === '/admin') {
      return location.pathname === '/admin';
    }
    if (path === '/admin/students') {
      return (
        location.pathname === '/admin/students' ||
        (location.pathname.startsWith('/admin/students/') &&
          !location.pathname.startsWith('/admin/students/codes') &&
          !location.pathname.startsWith('/admin/students/import'))
      );
    }
    if (path === '/admin/educational-files') {
      return (
        location.pathname === '/admin/educational-files' ||
        location.pathname.startsWith('/admin/educational-files/') ||
        location.pathname === '/admin/files' ||
        location.pathname.startsWith('/admin/files/')
      );
    }
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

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
      navigate('/login/staff');
    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7FC] flex flex-col md:flex-row overflow-x-hidden">
      {/* Desktop Obsidian-Iris Sidebar */}
      <aside className="hidden md:flex w-64 flex-col fixed inset-y-0 start-0 border-e border-[#8B85C9]/20 bg-[#141026] text-white z-30">
        {/* Branding & Role Badge */}
        <div className="p-5 border-b border-[#8B85C9]/15 space-y-3">
          <Link to={roleHomePath} className="inline-flex items-center">
            <PortalBrandMark variant="dark" size="sm" />
          </Link>
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold whitespace-nowrap',
                roleBadge.pillClass
              )}
            >
              <span
                className={cn(
                  'w-1.5 h-1.5 rounded-full',
                  role === 'admin' || role === 'super_admin' ? 'bg-[#F0B775]' : 'bg-[#8B85C9]'
                )}
              />
              {roleBadge.label}
            </span>
            {user?.fullName && (
              <span className="text-[11px] text-[#9E97C4] truncate">{user.fullName}</span>
            )}
          </div>
        </div>

        {/* Role-Filtered Grouped Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {groupedSections.map((group) => {
            const isArchive = group.key === 'archive';
            const visible = !isArchive || isArchiveOpen;
            return (
              <div key={group.key} className="space-y-1">
                {isArchive ? (
                  <button
                    type="button"
                    onClick={() => setIsArchiveOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest text-[#7F78A8] hover:text-[#CFC9E8] hover:bg-[#1F183B]/60 transition-colors cursor-pointer"
                  >
                    <span>{group.title}</span>
                    <ChevronDown
                      className={cn(
                        'w-3.5 h-3.5 transition-transform',
                        isArchiveOpen && 'rotate-180'
                      )}
                    />
                  </button>
                ) : (
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#7F78A8]">
                    {group.title}
                  </div>
                )}
                {visible &&
                  group.items.map((item) => {
                    const isActive = isRouteActive(item.path);
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        className={cn(
                          'group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 font-medium text-sm border',
                          isActive
                            ? 'bg-[#4D3C82] border-[#8B85C9]/35 text-white font-bold shadow-[0_6px_18px_-10px_rgba(77,60,130,0.9)]'
                            : 'border-transparent text-[#B9B3D6] hover:bg-[#1F183B] hover:text-white'
                        )}
                      >
                        <item.icon
                          className={cn(
                            'w-4 h-4 shrink-0 transition-colors',
                            isActive ? 'text-[#F0B775]' : 'text-[#8B85C9] group-hover:text-[#CFC9E8]'
                          )}
                        />
                        <span className="truncate flex-1">{item.label}</span>
                        {isActive && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F0B775] shrink-0" />
                        )}
                      </Link>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-4 border-t border-[#8B85C9]/15 bg-[#100C20] space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-medium text-[#9E97C4]">{t('common.languageLabel')}</span>
            <LanguageSwitcher className="bg-[#1F183B] border-[#8B85C9]/30 text-[#F8F7FC] hover:bg-[#2A2150]" />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[42px] flex items-center justify-center gap-2 px-4 rounded-xl border border-rose-500/25 bg-rose-950/20 text-rose-300 font-bold text-xs hover:bg-rose-950/45 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{t('common.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 pt-safe bg-[#141026] text-white border-b border-[#8B85C9]/20 px-3 flex items-center justify-between gap-2">
        <Link to={roleHomePath} className="flex items-center gap-2.5 min-w-0">
          <PortalBrandMark variant="dark" size="sm" />
          <div className="min-w-0 border-s border-[#8B85C9]/25 ps-2.5">
            <span className="block text-xs font-black font-cairo text-white truncate">
              {activeLabel}
            </span>
            <p className="text-[10px] text-[#F0B775] font-semibold truncate leading-tight">
              {roleBadge.label}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <LanguageSwitcher className="h-9 px-2 bg-[#1F183B] border-[#8B85C9]/30 text-[#F8F7FC] hover:bg-[#2A2150]" />
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label={t('admin.openMenuAria')}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-[#1F183B] border border-[#8B85C9]/25 hover:bg-[#2A2150] text-white flex items-center justify-center gap-1.5 text-xs font-bold active:scale-95 transition-all cursor-pointer"
          >
            <Menu className="w-5 h-5 text-[#F0B775]" />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label={t('common.logout')}
            className="w-11 h-11 rounded-xl bg-[#1F183B] border border-rose-500/25 hover:bg-rose-950/50 text-rose-300 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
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

      {/* Mobile Bottom 5-Tab Navigation (Role-Aware) */}
      <nav
        aria-label={t('nav.adminNavAria')}
        className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-[#DDD9EE] pb-safe z-40"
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
                  isActive ? 'text-[#4D3C82] font-bold' : 'text-[#6D678F] hover:text-[#1E1B3A]'
                )}
              >
                {isActive && (
                  <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#4D3C82]" />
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
              'flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors relative cursor-pointer',
              isMoreTabActive ? 'text-[#4D3C82] font-bold' : 'text-[#6D678F] hover:text-[#1E1B3A]'
            )}
          >
            {isMoreTabActive && (
              <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#4D3C82]" />
            )}
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[11px] leading-none">{t('nav.menu')}</span>
          </button>
        </div>
      </nav>

      {/* Mobile Full Slide-Over Drawer (Role-Filtered) */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#0D0A1B]/70 backdrop-blur-[2px]"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[86vw] max-w-sm h-full bg-[#141026] text-white shadow-2xl flex flex-col me-auto border-e border-[#8B85C9]/20">
            <div className="p-4 border-b border-[#8B85C9]/15 flex items-center justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <PortalBrandMark variant="dark" size="sm" />
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap',
                      roleBadge.pillClass
                    )}
                  >
                    {roleBadge.label}
                  </span>
                  {user?.fullName && (
                    <span className="text-xs text-[#B9B3D6] truncate">{user.fullName}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label={t('nav.closeMenu')}
                className="w-11 h-11 rounded-xl bg-[#1F183B] border border-[#8B85C9]/30 flex items-center justify-center text-[#E6E3FA] shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {groupedSections.map((group) => {
                const isArchive = group.key === 'archive';
                const visible = !isArchive || isArchiveOpen;
                return (
                  <div key={group.key} className="space-y-1">
                    {isArchive ? (
                      <button
                        type="button"
                        onClick={() => setIsArchiveOpen((prev) => !prev)}
                        className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest text-[#7F78A8] hover:text-[#CFC9E8] transition-colors cursor-pointer"
                      >
                        <span>{group.title}</span>
                        <ChevronDown
                          className={cn(
                            'w-3.5 h-3.5 transition-transform',
                            isArchiveOpen && 'rotate-180'
                          )}
                        />
                      </button>
                    ) : (
                      <div className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-widest text-[#7F78A8]">
                        {group.title}
                      </div>
                    )}
                    {visible &&
                      group.items.map((item) => {
                        const isActive = isRouteActive(item.path);
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => setIsDrawerOpen(false)}
                            className={cn(
                              'flex items-center gap-3 px-4 min-h-[46px] rounded-xl text-sm font-semibold transition-colors border',
                              isActive
                                ? 'bg-[#4D3C82] border-[#8B85C9]/35 text-white font-bold'
                                : 'border-transparent text-[#CFC9E8] hover:bg-[#1F183B]'
                            )}
                          >
                            <item.icon
                              className={cn(
                                'w-4 h-4 shrink-0',
                                isActive ? 'text-[#F0B775]' : 'text-[#8B85C9]'
                              )}
                            />
                            <span className="truncate flex-1">{item.label}</span>
                            {isActive && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#F0B775] shrink-0" />
                            )}
                          </Link>
                        );
                      })}
                  </div>
                );
              })}
            </div>

            <div className="p-3.5 border-t border-[#8B85C9]/15 bg-[#100C20] pb-safe space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-medium text-[#9E97C4]">
                  {t('common.languageLabel')}
                </span>
                <LanguageSwitcher className="bg-[#1F183B] border-[#8B85C9]/30 text-[#F8F7FC] hover:bg-[#2A2150]" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl bg-rose-950/25 border border-rose-500/30 text-rose-300 font-bold text-sm hover:bg-rose-950/50 transition-colors cursor-pointer"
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
