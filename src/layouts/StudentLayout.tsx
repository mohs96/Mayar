import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  FolderOpen,
  Languages,
  TrendingUp,
  ClipboardList,
  Compass,
  ChevronDown,
  ArrowLeft,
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

interface NavItem {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  path: string;
  subtitle?: string;
  matchPrefixes?: string[];
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'today',
    title: 'اليوم والخطة',
    items: [
      { icon: Home, label: 'الرئيسية', path: '/student' },
      { icon: Compass, label: 'خطتي الدراسية', path: '/student/study-plan' },
      { icon: CalendarIcon, label: 'التقويم', path: '/student/calendar' },
    ],
  },
  {
    id: 'learning',
    title: 'التعلم والمصادر',
    items: [
      {
        icon: BookOpen,
        label: 'المنهج والفصول',
        path: '/student/curriculum',
        matchPrefixes: ['/student/chapter', '/student/unit', '/student/lesson'],
      },
      { icon: BookMarked, label: 'الكتب المدرسية', path: '/student/textbooks' },
      { icon: FolderOpen, label: 'مكتبة الملفات التعليمية', path: '/student/files' },
    ],
  },
  {
    id: 'practice',
    title: 'التدريب والمراجعة',
    items: [
      {
        icon: Database,
        label: 'بنك الأسئلة',
        path: '/student/questions',
        matchPrefixes: ['/student/question/'],
      },
      { icon: Star, label: 'الأسئلة الوزارية', path: '/student/ministerial' },
      {
        icon: Zap,
        label: 'البطاقات الذكية',
        subtitle: 'قبل الامتحان بـ5 د',
        path: '/student/flashcards',
      },
      { icon: Sparkles, label: 'التدريب التكيفي', path: '/student/adaptive-practice' },
      { icon: AlertTriangle, label: 'دفتر أخطائي', path: '/student/mistakes' },
    ],
  },
  {
    id: 'assessment',
    title: 'الامتحانات والأداء',
    items: [
      {
        icon: CheckSquare,
        label: 'الامتحانات',
        path: '/student/exams',
        matchPrefixes: ['/student/exam/', '/student/result/'],
      },
      {
        icon: ClipboardList,
        label: 'الواجبات',
        path: '/student/assignments',
        matchPrefixes: ['/student/assignment/', '/student/assignment-result/'],
      },
      { icon: TrendingUp, label: 'تقدّمي وتحليلاتي', path: '/student/progress' },
      { icon: Trophy, label: 'الإنجازات', path: '/student/achievements' },
    ],
  },
  {
    id: 'tools',
    title: 'المساعد والأدوات',
    items: [
      { icon: Bot, label: 'المعلم الذكي', path: '/student/ai-tutor' },
      { icon: BarChart3, label: 'استوديو الرسوم والمخططات', path: '/student/charts-studio' },
      { icon: Languages, label: 'الترجمة الصوتية الفورية', path: '/student/live-translate' },
    ],
  },
];

const UTILITY_ITEMS: NavItem[] = [
  { icon: Search, label: 'البحث الشامل', path: '/student/search' },
  { icon: Bell, label: 'الإشعارات', path: '/student/notifications' },
  { icon: UserIcon, label: 'حسابي', path: '/student/profile' },
];

const ALL_SEARCHABLE_ITEMS: Array<NavItem & { groupTitle: string }> = [
  ...NAV_GROUPS.flatMap((group) =>
    group.items.map((item) => ({ ...item, groupTitle: group.title }))
  ),
  ...UTILITY_ITEMS.map((item) => ({ ...item, groupTitle: 'الأدوات والحساب' })),
];

const PRIMARY_BOTTOM_ITEMS: Array<NavItem & { activePaths: string[] }> = [
  { icon: Home, label: 'الرئيسية', path: '/student', activePaths: ['/student'] },
  {
    icon: BookOpen,
    label: 'المنهج',
    path: '/student/curriculum',
    activePaths: ['/student/curriculum', '/student/chapter', '/student/unit', '/student/lesson'],
  },
  {
    icon: Database,
    label: 'التدريب',
    path: '/student/questions',
    activePaths: [
      '/student/questions',
      '/student/question/',
      '/student/ministerial',
      '/student/flashcards',
      '/student/adaptive-practice',
      '/student/mistakes',
    ],
  },
  {
    icon: CheckSquare,
    label: 'الامتحانات',
    path: '/student/exams',
    activePaths: [
      '/student/exams',
      '/student/exam/',
      '/student/result/',
      '/student/assignments',
      '/student/assignment/',
      '/student/assignment-result/',
    ],
  },
];

export function StudentLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { refreshUser } = useAuth();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [genderSelection, setGenderSelection] = useState<StudentGender | null>(null);
  const [savingGender, setSavingGender] = useState(false);
  const [genderError, setGenderError] = useState('');

  const accountMenuRef = useRef<HTMLDivElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName),
    [user?.gender, user?.fullName]
  );

  // Full-screen exam or assignment player hides outer shell bars to prevent distractions/double headers
  const isFocusedPlayerRoute = /^\/student\/(exam\/[^/]+|assignment\/[^/]+\/play)/.test(
    location.pathname
  );

  useEffect(() => {
    setIsDrawerOpen(false);
    setIsAccountMenuOpen(false);
    setIsSearchFocused(false);
    setActiveSearchIndex(-1);
  }, [location.pathname]);

  useEffect(() => {
    setActiveSearchIndex(-1);
  }, [quickSearch, isSearchFocused]);

  useEffect(() => {
    if (isSearchFocused && activeSearchIndex >= 0) {
      optionRefs.current[activeSearchIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeSearchIndex, isSearchFocused]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setIsAccountMenuOpen(false);
      }
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
        setActiveSearchIndex(-1);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAccountMenuOpen(false);
        setIsDrawerOpen(false);
        if (isSearchFocused) {
          setIsSearchFocused(false);
          setActiveSearchIndex(-1);
          searchInputRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSearchFocused]);

  const isItemActive = (item: NavItem) => {
    if (item.path === '/student') {
      return location.pathname === '/student' || location.pathname === '/student/';
    }
    if (location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)) {
      return true;
    }
    if (item.matchPrefixes?.some((prefix) => location.pathname.startsWith(prefix))) {
      return true;
    }
    return false;
  };

  const isBottomItemActive = (item: (typeof PRIMARY_BOTTOM_ITEMS)[number]) => {
    if (item.path === '/student') {
      return location.pathname === '/student' || location.pathname === '/student/';
    }
    return item.activePaths.some((p) => location.pathname.startsWith(p));
  };

  const isMoreTabActive =
    isDrawerOpen || !PRIMARY_BOTTOM_ITEMS.some((item) => isBottomItemActive(item));

  const currentPageMeta = useMemo(() => {
    for (const group of NAV_GROUPS) {
      const matched = group.items.find((item) => isItemActive(item));
      if (matched) return { groupTitle: group.title, title: matched.label };
    }
    const utilMatched = UTILITY_ITEMS.find((item) => isItemActive(item));
    if (utilMatched) return { groupTitle: 'الحساب والأدوات', title: utilMatched.label };
    return { groupTitle: 'منصة مِعيار', title: 'مساحة الطالب' };
  }, [location.pathname]);

  const filteredQuickItems = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return ALL_SEARCHABLE_ITEMS.slice(0, 6);
    return ALL_SEARCHABLE_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.groupTitle.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q))
    ).slice(0, 7);
  }, [quickSearch]);

  const buildFullSearchUrl = (raw: string) => {
    const trimmed = raw.trim();
    return trimmed ? `/student/search?q=${encodeURIComponent(trimmed)}` : '/student/search';
  };

  const totalQuickOptions = filteredQuickItems.length + 1; // +1 for "البحث الشامل"
  const activeOptionId =
    isSearchFocused && activeSearchIndex >= 0
      ? `student-quick-search-option-${activeSearchIndex}`
      : undefined;

  const liveSearchAnnouncement = useMemo(() => {
    if (!isSearchFocused || !quickSearch.trim()) return '';
    if (filteredQuickItems.length === 0) {
      return 'لا توجد صفحات مطابقة. يمكنك الانتقال إلى البحث الشامل.';
    }
    if (filteredQuickItems.length === 1) {
      return 'تم العثور على نتيجة واحدة.';
    }
    return `تم العثور على ${filteredQuickItems.length} نتائج.`;
  }, [isSearchFocused, quickSearch, filteredQuickItems.length]);

  const navigateAndResetSearch = (targetUrl: string) => {
    navigate(targetUrl);
    setQuickSearch('');
    setIsSearchFocused(false);
    setActiveSearchIndex(-1);
  };

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSearchFocused && activeSearchIndex >= 0) {
      if (activeSearchIndex < filteredQuickItems.length) {
        navigateAndResetSearch(filteredQuickItems[activeSearchIndex].path);
        return;
      }
      navigateAndResetSearch(buildFullSearchUrl(quickSearch));
      return;
    }
    // Always preserve user's search term when submitting without an active page highlight
    navigateAndResetSearch(buildFullSearchUrl(quickSearch));
  };

  const handleQuickSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isSearchFocused) {
        setIsSearchFocused(true);
        setActiveSearchIndex(0);
        return;
      }
      setActiveSearchIndex((prev) => (prev + 1) % totalQuickOptions);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isSearchFocused) {
        setIsSearchFocused(true);
        setActiveSearchIndex(totalQuickOptions - 1);
        return;
      }
      setActiveSearchIndex((prev) => (prev <= 0 ? totalQuickOptions - 1 : prev - 1));
    } else if (e.key === 'Escape') {
      if (isSearchFocused) {
        e.preventDefault();
        e.stopPropagation();
        setIsSearchFocused(false);
        setActiveSearchIndex(-1);
        searchInputRef.current?.focus();
      }
    }
  };

  const handleLogout = async () => {
    try {
      setIsDrawerOpen(false);
      setIsAccountMenuOpen(false);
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

  const userInitial = user?.fullName?.trim()?.charAt(0) || 'م';

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col md:flex-row overflow-x-hidden transition-colors duration-200',
        persona.shellBgClass
      )}
    >
      {/* Desktop Grouped Sidebar */}
      <aside
        aria-label="القائمة الجانبية"
        className="hidden md:flex w-[264px] flex-col fixed inset-y-0 right-0 border-l border-border-hairline bg-surface-card z-30"
      >
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-border-hairline shrink-0">
          <Link to="/student" className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-600 text-white font-cairo font-black text-base flex items-center justify-center shrink-0">
              م
            </div>
            <div className="min-w-0">
              <div className="text-lg font-black text-slate-900 font-cairo leading-none tracking-tight">
                مِعيار
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-1 leading-none">
                {persona.roleLabel}
              </p>
            </div>
          </Link>
        </div>

        {/* 5 Organized Navigation Groups */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="space-y-1">
              <h2 className="px-3 pb-1 text-[11px] font-bold text-slate-500 tracking-wide">
                {group.title}
              </h2>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isItemActive(item);
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm transition-colors duration-150 relative',
                        active
                          ? 'bg-primary-50 text-primary-700 font-bold'
                          : 'text-slate-700 font-medium hover:bg-slate-100 hover:text-slate-900'
                      )}
                    >
                      <item.icon
                        className={cn(
                          'w-4 h-4 shrink-0',
                          active ? 'text-primary-600' : 'text-slate-400'
                        )}
                      />
                      <span className="truncate flex-1">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer Account Snapshot */}
        <div className="p-3 border-t border-border-hairline space-y-1.5 shrink-0">
          <Link
            to="/student/profile"
            className={cn(
              'flex items-center gap-2.5 px-2.5 py-2 rounded-xl transition-colors duration-150',
              isItemActive(UTILITY_ITEMS[2])
                ? 'bg-primary-50 text-primary-800'
                : 'hover:bg-slate-100'
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-primary-100 text-primary-800 font-bold text-xs flex items-center justify-center shrink-0">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate">
                {user?.fullName || 'حسابي'}
              </p>
              <p className="text-[11px] text-slate-500 truncate tabular-nums">
                {user?.studentCode || 'إدارة الحساب'}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] flex items-center justify-center gap-2 px-3 text-danger-700 font-semibold text-xs rounded-xl hover:bg-danger-50 transition-colors duration-150 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Content Shell */}
      <div className="flex-1 min-w-0 md:mr-[264px] flex flex-col min-h-screen">
        {/* Desktop Unified Top Header (hidden on focused players) */}
        {!isFocusedPlayerRoute && (
          <header className="hidden md:flex sticky top-0 z-20 h-16 bg-surface-card/95 backdrop-blur-md border-b border-border-hairline px-6 lg:px-8 items-center justify-between gap-4 shrink-0">
            {/* Section Breadcrumb */}
            <div className="min-w-0 shrink-0">
              <div className="text-[11px] font-medium text-slate-500 leading-none">
                {currentPageMeta.groupTitle}
              </div>
              <div className="text-sm font-bold font-cairo text-slate-900 leading-snug mt-0.5 truncate">
                {currentPageMeta.title}
              </div>
            </div>

            {/* Unified Search Field */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-md mx-auto">
              <form onSubmit={handleQuickSearchSubmit} className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isSearchFocused}
                  aria-controls="student-quick-search-listbox"
                  aria-activedescendant={activeOptionId}
                  value={quickSearch}
                  onFocus={() => setIsSearchFocused(true)}
                  onChange={(e) => {
                    setQuickSearch(e.target.value);
                    if (!isSearchFocused) setIsSearchFocused(true);
                  }}
                  onKeyDown={handleQuickSearchKeyDown}
                  placeholder="ابحث عن درس، سؤال وزاري، بطاقة أو صفحة..."
                  aria-label="البحث السريع في المنصة"
                  className="w-full h-10 pr-10 pl-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-600/15 transition-colors duration-150"
                />
              </form>

              <div className="sr-only" aria-live="polite" aria-atomic="true">
                {liveSearchAnnouncement}
              </div>

              {isSearchFocused && (
                <div className="absolute top-12 inset-x-0 bg-surface-card border border-border-hairline rounded-2xl shadow-lg overflow-hidden z-40">
                  <div className="px-3.5 py-2 border-b border-slate-100 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                    <span>{quickSearch.trim() ? 'نتائج الصفحات والأدوات' : 'انتقال سريع'}</span>
                    <span className="text-slate-400 font-normal">↑↓ للتنقل · Esc للإغلاق</span>
                  </div>
                  <div
                    id="student-quick-search-listbox"
                    role="listbox"
                    aria-label="نتائج البحث السريع"
                  >
                    <div className="py-1 max-h-72 overflow-y-auto">
                      {filteredQuickItems.length > 0 ? (
                        filteredQuickItems.map((item, idx) => {
                          const isHighlighted = activeSearchIndex === idx;
                          return (
                            <Link
                              key={item.path}
                              ref={(el) => {
                                optionRefs.current[idx] = el;
                              }}
                              id={`student-quick-search-option-${idx}`}
                              role="option"
                              aria-selected={isHighlighted}
                              to={item.path}
                              onMouseEnter={() => setActiveSearchIndex(idx)}
                              onClick={() => {
                                setIsSearchFocused(false);
                                setActiveSearchIndex(-1);
                                setQuickSearch('');
                              }}
                              className={cn(
                                'flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors',
                                isHighlighted
                                  ? 'bg-primary-50 text-primary-800'
                                  : 'hover:bg-slate-50'
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <item.icon
                                  className={cn(
                                    'w-4 h-4 shrink-0',
                                    isHighlighted ? 'text-primary-600' : 'text-slate-400'
                                  )}
                                />
                                <div className="min-w-0">
                                  <div
                                    className={cn(
                                      'text-sm font-semibold truncate',
                                      isHighlighted ? 'text-primary-800' : 'text-slate-800'
                                    )}
                                  >
                                    {item.label}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {item.groupTitle}
                                  </div>
                                </div>
                              </div>
                              <ArrowLeft
                                className={cn(
                                  'w-3.5 h-3.5 shrink-0',
                                  isHighlighted ? 'text-primary-600' : 'text-slate-300'
                                )}
                              />
                            </Link>
                          );
                        })
                      ) : (
                        <div className="px-4 py-4 text-xs text-slate-500 text-center">
                          لا توجد صفحة مطابقة — جرّب البحث الشامل في المحتوى
                        </div>
                      )}
                    </div>
                    <Link
                      ref={(el) => {
                        optionRefs.current[filteredQuickItems.length] = el;
                      }}
                      id={`student-quick-search-option-${filteredQuickItems.length}`}
                      role="option"
                      aria-selected={activeSearchIndex === filteredQuickItems.length}
                      to={buildFullSearchUrl(quickSearch)}
                      onMouseEnter={() => setActiveSearchIndex(filteredQuickItems.length)}
                      onClick={() => {
                        setIsSearchFocused(false);
                        setActiveSearchIndex(-1);
                        setQuickSearch('');
                      }}
                      className={cn(
                        'flex items-center justify-between px-3.5 py-2.5 border-t border-slate-100 text-xs font-bold transition-colors',
                        activeSearchIndex === filteredQuickItems.length
                          ? 'bg-primary-100 text-primary-900'
                          : 'bg-slate-50 text-primary-700 hover:bg-primary-50'
                      )}
                    >
                      <span>
                        {quickSearch.trim()
                          ? `البحث الشامل عن «${quickSearch.trim()}»`
                          : 'البحث الشامل في الدروس والأسئلة والبطاقات'}
                      </span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Right Controls: Notifications + Account Menu */}
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/student/notifications"
                aria-label="الإشعارات"
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center transition-colors duration-150 relative',
                  isItemActive(UTILITY_ITEMS[1])
                    ? 'bg-primary-50 text-primary-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                )}
              >
                <div className="relative">
                  <Bell className="w-5 h-5" />
                  <NotificationBadge className="-top-2 -right-2 border-2 border-white" />
                </div>
              </Link>

              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                  aria-expanded={isAccountMenuOpen}
                  aria-haspopup="menu"
                  className="h-10 pl-2.5 pr-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center gap-2 transition-colors duration-150 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-lg bg-primary-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                  <span className="text-xs font-bold text-slate-800 max-w-[130px] truncate">
                    {user?.fullName || 'حسابي'}
                  </span>
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 text-slate-400 transition-transform duration-150',
                      isAccountMenuOpen && 'rotate-180'
                    )}
                  />
                </button>

                {isAccountMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-12 w-56 bg-surface-card border border-border-hairline rounded-2xl shadow-lg p-1.5 z-40"
                  >
                    <div className="px-3 py-2 border-b border-slate-100 mb-1">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {user?.fullName || 'طالب مِعيار'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {persona.roleLabel}
                      </p>
                    </div>
                    <Link
                      role="menuitem"
                      to="/student/profile"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <UserIcon className="w-4 h-4 text-slate-400" />
                      حسابي والإعدادات
                    </Link>
                    <Link
                      role="menuitem"
                      to="/student/progress"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <TrendingUp className="w-4 h-4 text-slate-400" />
                      تقدّمي وتحليلاتي
                    </Link>
                    <Link
                      role="menuitem"
                      to="/student/notifications"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <Bell className="w-4 h-4 text-slate-400" />
                      الإشعارات
                    </Link>
                    <div className="border-t border-slate-100 my-1" />
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-danger-700 hover:bg-danger-50 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      تسجيل الخروج
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Mobile Compact Top Header (hidden during focused exam/assignment player) */}
        {!isFocusedPlayerRoute && (
          <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 pt-safe bg-surface-card/95 backdrop-blur-md border-b border-border-hairline px-3 flex items-center justify-between gap-2">
            <Link to="/student" className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary-600 text-white font-cairo font-black text-base flex items-center justify-center shrink-0">
                م
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-black font-cairo text-slate-900 leading-none">
                    مِعيار
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 leading-none whitespace-nowrap">
                    · {persona.isFemale ? 'طالبة' : 'طالب'}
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
                className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition-colors"
              >
                <Search className="w-5 h-5" />
              </Link>
              <Link
                to="/student/notifications"
                aria-label="الإشعارات"
                className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition-colors relative"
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
                className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-800 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </header>
        )}

        {/* Main Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto">
          <div
            className={cn(
              isFocusedPlayerRoute
                ? 'p-0'
                : 'pt-[4.25rem] pb-24 px-3.5 sm:px-5 md:pt-7 md:pb-10 md:px-6 lg:px-8'
            )}
          >
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile Bottom 5-Tab Navigation */}
      {!isFocusedPlayerRoute && (
        <nav
          aria-label="التنقل الرئيسي"
          className="md:hidden fixed bottom-0 left-0 right-0 bg-surface-card/95 backdrop-blur-md border-t border-border-hairline pb-safe z-40"
        >
          <div className="grid grid-cols-5 h-16">
            {PRIMARY_BOTTOM_ITEMS.map((item) => {
              const active = isBottomItemActive(item);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsDrawerOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors relative',
                    active ? 'text-primary-700 font-bold' : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  {active && (
                    <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-primary-600" />
                  )}
                  <item.icon className="w-5 h-5" />
                  <span className="text-[11px] leading-none truncate max-w-[92%]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              aria-expanded={isDrawerOpen}
              className={cn(
                'flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors relative',
                isMoreTabActive ? 'text-primary-700 font-bold' : 'text-slate-500 hover:text-slate-800'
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

      {/* Mobile Full Grouped Drawer Sheet */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="قائمة التنقل الكاملة">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[86vw] max-w-sm h-full bg-surface-card shadow-2xl flex flex-col mr-auto border-r border-border-hairline">
            <div className="p-4 border-b border-border-hairline flex items-center justify-between gap-3 bg-primary-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-primary-600 text-white font-cairo font-black text-lg flex items-center justify-center shrink-0">
                  {userInitial}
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
                      {[user?.governorate, user?.school].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="إغلاق القائمة"
                className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <h2 className="px-3 pb-1 text-[11px] font-bold text-slate-500 tracking-wide">
                    {group.title}
                  </h2>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const active = isItemActive(item);
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => setIsDrawerOpen(false)}
                          className={cn(
                            'flex items-center justify-between gap-3 px-3.5 min-h-[46px] rounded-xl text-sm transition-colors',
                            active
                              ? 'bg-primary-50 text-primary-700 font-bold'
                              : 'text-slate-700 font-medium hover:bg-slate-50 active:bg-slate-100'
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <item.icon
                              className={cn(
                                'w-5 h-5 shrink-0',
                                active ? 'text-primary-600' : 'text-slate-400'
                              )}
                            />
                            <span className="truncate">{item.label}</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="space-y-1 pt-2 border-t border-slate-100">
                <h2 className="px-3 pb-1 text-[11px] font-bold text-slate-500 tracking-wide">
                  الأدوات والحساب
                </h2>
                {UTILITY_ITEMS.map((item) => {
                  const active = isItemActive(item);
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setIsDrawerOpen(false)}
                      className={cn(
                        'flex items-center justify-between gap-3 px-3.5 min-h-[46px] rounded-xl text-sm transition-colors',
                        active
                          ? 'bg-primary-50 text-primary-700 font-bold'
                          : 'text-slate-700 font-medium hover:bg-slate-50 active:bg-slate-100'
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <item.icon
                          className={cn(
                            'w-5 h-5 shrink-0',
                            active ? 'text-primary-600' : 'text-slate-400'
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.path === '/student/notifications' && (
                        <NotificationBadge className="static translate-x-0 translate-y-0" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 border-t border-border-hairline bg-slate-50/70 pb-safe">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 rounded-xl bg-white border border-danger-200 text-danger-700 font-bold text-sm hover:bg-danger-50 transition-colors"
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
              <p className="text-xs font-bold text-danger-700 text-center">{genderError}</p>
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
