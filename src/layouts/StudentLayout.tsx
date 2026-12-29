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
  Crown,
  FileCheck2,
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
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { SubscriptionTrialBanner } from '../components/subscription/SubscriptionTrialBanner';
import { OfflineStatusBanner } from '../components/student/OfflineStatusBanner';
import { FocusTimerDock } from '../components/student/FocusTimerDock';
import { useFocusMode } from '../context/FocusModeContext';
import { useTranslation } from '../i18n';

interface NavItem {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  labelKey: string;
  path: string;
  subtitleKey?: string;
  matchPrefixes?: string[];
}

interface NavGroup {
  id: string;
  titleKey: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'today',
    titleKey: 'nav.groups.today',
    items: [
      { icon: Home, labelKey: 'nav.home', path: '/student' },
      { icon: Compass, labelKey: 'nav.studyPlan', path: '/student/study-plan' },
      { icon: CalendarIcon, labelKey: 'nav.calendar', path: '/student/calendar' },
    ],
  },
  {
    id: 'learning',
    titleKey: 'nav.groups.learning',
    items: [
      {
        icon: BookOpen,
        labelKey: 'nav.curriculum',
        path: '/student/curriculum',
        matchPrefixes: ['/student/chapter', '/student/unit', '/student/lesson'],
      },
      { icon: BookMarked, labelKey: 'nav.textbooks', path: '/student/textbooks' },
      { icon: FolderOpen, labelKey: 'nav.files', path: '/student/files' },
    ],
  },
  {
    id: 'practice',
    titleKey: 'nav.groups.practice',
    items: [
      {
        icon: Database,
        labelKey: 'nav.questions',
        path: '/student/questions',
        matchPrefixes: ['/student/question/'],
      },
      { icon: Star, labelKey: 'nav.ministerial', path: '/student/ministerial' },
      {
        icon: Zap,
        labelKey: 'nav.flashcards',
        subtitleKey: 'nav.flashcardsSub',
        path: '/student/flashcards',
      },
      { icon: Sparkles, labelKey: 'nav.adaptivePractice', path: '/student/adaptive-practice' },
      { icon: AlertTriangle, labelKey: 'nav.mistakes', path: '/student/mistakes' },
      { icon: CheckSquare, labelKey: 'nav.decisionCheck', path: '/student/decision-check' },
    ],
  },
  {
    id: 'assessment',
    titleKey: 'nav.groups.assessment',
    items: [
      { icon: FileCheck2, labelKey: 'nav.ministerialExam', path: '/student/ministerial-exam' },
      {
        icon: CheckSquare,
        labelKey: 'nav.exams',
        path: '/student/exams',
        matchPrefixes: ['/student/exam/', '/student/result/'],
      },
      {
        icon: ClipboardList,
        labelKey: 'nav.assignments',
        path: '/student/assignments',
        matchPrefixes: ['/student/assignment/', '/student/assignment-result/'],
      },
      { icon: TrendingUp, labelKey: 'nav.progress', path: '/student/progress' },
      { icon: Trophy, labelKey: 'nav.achievements', path: '/student/achievements' },
    ],
  },
  {
    id: 'tools',
    titleKey: 'nav.groups.tools',
    items: [
      { icon: Bot, labelKey: 'nav.aiTutor', path: '/student/ai-tutor' },
      { icon: BarChart3, labelKey: 'nav.chartsStudio', path: '/student/charts-studio' },
      { icon: Languages, labelKey: 'nav.liveTranslate', path: '/student/live-translate' },
    ],
  },
];

const UTILITY_ITEMS: NavItem[] = [
  { icon: Search, labelKey: 'nav.globalSearch', path: '/student/search' },
  { icon: Bell, labelKey: 'nav.notifications', path: '/student/notifications' },
  { icon: UserIcon, labelKey: 'nav.profile', path: '/student/profile' },
];

const ALL_SEARCHABLE_ITEMS: Array<NavItem & { groupTitleKey: string }> = [
  ...NAV_GROUPS.flatMap((group) =>
    group.items.map((item) => ({ ...item, groupTitleKey: group.titleKey }))
  ),
  ...UTILITY_ITEMS.map((item) => ({ ...item, groupTitleKey: 'nav.groups.account' })),
];

const PRIMARY_BOTTOM_ITEMS: Array<NavItem & { activePaths: string[] }> = [
  { icon: Home, labelKey: 'nav.home', path: '/student', activePaths: ['/student'] },
  {
    icon: BookOpen,
    labelKey: 'nav.curriculumShort',
    path: '/student/curriculum',
    activePaths: ['/student/curriculum', '/student/chapter', '/student/unit', '/student/lesson'],
  },
  {
    icon: Database,
    labelKey: 'nav.practiceShort',
    path: '/student/questions',
    activePaths: [
      '/student/questions',
      '/student/question/',
      '/student/ministerial',
      '/student/flashcards',
      '/student/adaptive-practice',
      '/student/mistakes',
      '/student/decision-check',
    ],
  },
  {
    icon: CheckSquare,
    labelKey: 'nav.exams',
    path: '/student/exams',
    activePaths: [
      '/student/ministerial-exam',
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
  const { isZenMode } = useFocusMode();
  const { t, language } = useTranslation();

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
    () => getStudentPersona(user?.gender, user?.fullName, language),
    [user?.gender, user?.fullName, language]
  );

  // Full-screen exam/assignment player OR Zen Mode hides outer shell bars to eliminate distractions
  const isFocusedPlayerRoute =
    isZenMode ||
    /^\/student\/(exam\/[^/]+|assignment\/[^/]+\/play)/.test(location.pathname);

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
      if (matched) return { groupTitle: t(group.titleKey), title: t(matched.labelKey) };
    }
    const utilMatched = UTILITY_ITEMS.find((item) => isItemActive(item));
    if (utilMatched) return { groupTitle: t('nav.groups.account'), title: t(utilMatched.labelKey) };
    return { groupTitle: t('nav.platformName'), title: t('nav.studentSpace') };
  }, [location.pathname, t]);

  const filteredQuickItems = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return ALL_SEARCHABLE_ITEMS.slice(0, 6);
    return ALL_SEARCHABLE_ITEMS.filter((item) => {
      const label = t(item.labelKey).toLowerCase();
      const groupTitle = t(item.groupTitleKey).toLowerCase();
      const subtitle = item.subtitleKey ? t(item.subtitleKey).toLowerCase() : '';
      return label.includes(q) || groupTitle.includes(q) || subtitle.includes(q);
    }).slice(0, 7);
  }, [quickSearch, t]);

  const buildFullSearchUrl = (raw: string) => {
    const trimmed = raw.trim();
    return trimmed ? `/student/search?q=${encodeURIComponent(trimmed)}` : '/student/search';
  };

  const totalQuickOptions = filteredQuickItems.length + 1;
  const activeOptionId =
    isSearchFocused && activeSearchIndex >= 0
      ? `student-quick-search-option-${activeSearchIndex}`
      : undefined;

  const liveSearchAnnouncement = useMemo(() => {
    if (!isSearchFocused || !quickSearch.trim()) return '';
    if (filteredQuickItems.length === 0) {
      return t('nav.searchNoMatchSr');
    }
    if (filteredQuickItems.length === 1) {
      return t('nav.searchOneResult');
    }
    return t('nav.searchManyResults', { count: filteredQuickItems.length });
  }, [isSearchFocused, quickSearch, filteredQuickItems.length, t]);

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
      setGenderError(err?.message || t('auth.savePreferenceError'));
    } finally {
      setSavingGender(false);
    }
  };

  const userInitial = user?.fullName?.trim()?.charAt(0) || t('common.brandMonogram');

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col md:flex-row overflow-x-hidden transition-colors duration-200',
        persona.shellBgClass
      )}
    >
      {/* Desktop Grouped Sidebar (hidden in Zen Focus Mode) */}
      {!isZenMode && (
      <aside
        aria-label={t('nav.sidebarLabel')}
        className="hidden md:flex w-[272px] flex-col fixed inset-y-0 start-0 border-e border-border-hairline bg-surface-card shadow-[0_0_28px_-12px_rgba(15,23,42,0.06)] dark:shadow-none z-30"
      >
        {/* Brand Header */}
        <div className="h-[68px] px-5 flex items-center gap-3 border-b border-border-hairline/90 shrink-0">
          <Link to="/student" className="flex items-center gap-3 min-w-0 group">
            <div className="w-9 h-9 rounded-xl bg-primary-600 text-white font-cairo font-black text-base flex items-center justify-center shrink-0 shadow-[0_4px_12px_-3px_rgba(15,23,42,0.22)] transition-transform duration-150 group-hover:scale-[1.03]">
              {t('common.brandMonogram')}
            </div>
            <div className="min-w-0">
              <div className="text-lg font-black text-slate-900 dark:text-slate-100 font-cairo leading-none tracking-tight">
                {t('common.brandName')}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1.5 leading-none">
                {persona.roleLabel}
              </p>
            </div>
          </Link>
        </div>

        {/* 5 Organized Navigation Groups */}
        <nav className="flex-1 px-3.5 py-5 space-y-6 overflow-y-auto no-scrollbar">
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="space-y-1.5">
              <h2 className="px-3.5 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500 tracking-wide">
                {t(group.titleKey)}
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
                        'group relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] transition-all duration-150',
                        active
                          ? 'bg-primary-50 text-primary-700 font-bold dark:bg-primary-500/15 dark:text-primary-300'
                          : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-surface-subtle hover:text-slate-900 dark:hover:text-white'
                      )}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-e-full bg-primary-600 dark:bg-primary-400"
                        />
                      )}
                      <item.icon
                        strokeWidth={active ? 2.15 : 1.75}
                        className={cn(
                          'w-[18px] h-[18px] shrink-0 transition-colors duration-150',
                          active
                            ? 'text-primary-600 dark:text-primary-400'
                            : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                        )}
                      />
                      <span className="truncate flex-1">{t(item.labelKey)}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer Account Snapshot */}
        <div className="p-3.5 border-t border-border-hairline/90 space-y-1.5 shrink-0 bg-surface-card">
          <Link
            to="/student/profile"
            className={cn(
              'flex items-center gap-2.5 px-3 py-2.5 rounded-xl transition-colors duration-150',
              isItemActive(UTILITY_ITEMS[2])
                ? 'bg-primary-50 text-primary-800 dark:bg-primary-500/15 dark:text-primary-200'
                : 'hover:bg-surface-subtle'
            )}
          >
            <div className="w-8 h-8 rounded-lg bg-primary-100 dark:bg-primary-500/20 text-primary-800 dark:text-primary-200 font-bold text-xs flex items-center justify-center shrink-0">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {user?.fullName || t('nav.profile')}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {user?.studentCode || t('nav.manageAccount')}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] flex items-center justify-center gap-2 px-3 text-danger-700 dark:text-rose-400 font-semibold text-xs rounded-xl hover:bg-danger-50 dark:hover:bg-rose-500/10 transition-colors duration-150 cursor-pointer"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
            {t('common.logout')}
          </button>
        </div>
      </aside>
      )}

      {/* Content Shell */}
      <div className={cn('flex-1 min-w-0 flex flex-col min-h-screen', !isZenMode && 'md:ms-[272px]')}>
        {/* Desktop Unified Top Header (hidden on focused players) */}
        {!isFocusedPlayerRoute && (
          <header className="hidden md:flex sticky top-0 z-20 h-[68px] backdrop-blur-md bg-surface-card/85 border-b border-border-hairline px-6 lg:px-10 items-center justify-between gap-6 shrink-0">
            {/* Section Breadcrumb */}
            <div className="min-w-0 shrink-0">
              <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                {currentPageMeta.groupTitle}
              </div>
              <div className="text-sm font-bold font-cairo text-slate-900 dark:text-slate-100 leading-snug mt-1 truncate">
                {currentPageMeta.title}
              </div>
            </div>

            {/* Unified Search Field */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-md mx-auto">
              <form onSubmit={handleQuickSearchSubmit} className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  placeholder={t('common.searchPlaceholder')}
                  aria-label={t('nav.quickSearchAria')}
                  className="w-full h-10 ps-10 pe-3.5 rounded-xl border border-border-hairline bg-surface-subtle/80 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-surface-card focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/15 transition-all duration-150"
                />
              </form>

              <div className="sr-only" aria-live="polite" aria-atomic="true">
                {liveSearchAnnouncement}
              </div>

              {isSearchFocused && (
                <div className="absolute top-12 inset-x-0 bg-surface-card border border-border-hairline rounded-2xl shadow-lg overflow-hidden z-40">
                  <div className="px-3.5 py-2 border-b border-slate-100 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                    <span>{quickSearch.trim() ? t('nav.pageResults') : t('nav.quickJump')}</span>
                    <span className="text-slate-400 font-normal">{t('nav.keyboardHint')}</span>
                  </div>
                  <div
                    id="student-quick-search-listbox"
                    role="listbox"
                    aria-label={t('nav.quickSearchResultsAria')}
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
                                    {t(item.labelKey)}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {t(item.groupTitleKey)}
                                  </div>
                                </div>
                              </div>
                              <ArrowLeft
                                className={cn(
                                  'w-3.5 h-3.5 shrink-0 ltr:rotate-180',
                                  isHighlighted ? 'text-primary-600' : 'text-slate-300'
                                )}
                              />
                            </Link>
                          );
                        })
                      ) : (
                        <div className="px-4 py-4 text-xs text-slate-500 text-center">
                          {t('nav.noPageMatch')}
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
                          ? t('nav.fullSearchFor', { query: quickSearch.trim() })
                          : t('nav.fullSearchDefault')}
                      </span>
                      <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* End Controls: LanguageSwitcher + Notifications + Account Menu */}
            <div className="flex items-center gap-2.5 shrink-0">
              <LanguageSwitcher />
              <Link
                to="/student/notifications"
                aria-label={t('nav.notifications')}
                className={cn(
                  'w-10 h-10 rounded-xl border border-transparent flex items-center justify-center transition-all duration-150 relative',
                  isItemActive(UTILITY_ITEMS[1])
                    ? 'bg-primary-50 text-primary-700 border-primary-100 dark:bg-primary-500/15 dark:text-primary-300 dark:border-primary-500/30'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-surface-subtle hover:border-border-hairline hover:text-slate-900 dark:hover:text-white'
                )}
              >
                <div className="relative">
                  <Bell className="w-[19px] h-[19px]" strokeWidth={1.75} />
                  <NotificationBadge className="-top-2 -end-2 border-2 border-surface-card" />
                </div>
              </Link>

              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                  aria-expanded={isAccountMenuOpen}
                  aria-haspopup="menu"
                  className="h-10 pe-3 ps-1.5 rounded-xl border border-border-hairline bg-surface-card/90 hover:bg-surface-subtle flex items-center gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-lg bg-primary-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {userInitial}
                  </div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 max-w-[130px] truncate">
                    {user?.fullName || t('nav.profile')}
                  </span>
                  <ChevronDown
                    strokeWidth={1.75}
                    className={cn(
                      'w-3.5 h-3.5 text-slate-400 transition-transform duration-150',
                      isAccountMenuOpen && 'rotate-180'
                    )}
                  />
                </button>

                {isAccountMenuOpen && (
                  <div
                    role="menu"
                    className="absolute end-0 top-12 w-56 bg-surface-card border border-border-hairline rounded-2xl shadow-[0_12px_32px_-8px_rgba(15,23,42,0.12)] dark:shadow-[0_16px_40px_-10px_rgba(0,0,0,0.5)] p-1.5 z-40"
                  >
                    <div className="px-3 py-2 border-b border-border-hairline/70 mb-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {user?.fullName || t('nav.miyarStudent')}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {persona.roleLabel}
                      </p>
                    </div>
                    <Link
                      role="menuitem"
                      to="/student/profile"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <UserIcon className="w-4 h-4 text-slate-400" />
                      {t('nav.profileSettings')}
                    </Link>
                    <Link
                      role="menuitem"
                      to="/student/progress"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <TrendingUp className="w-4 h-4 text-slate-400" />
                      {t('nav.progress')}
                    </Link>
                    <Link
                      role="menuitem"
                      to="/student/subscription"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-[#4D3C82] bg-[#F5F3FB] hover:bg-[#EAE6F7] transition-colors my-1"
                    >
                      <Crown className="w-4 h-4 text-[#F0B775]" />
                      الاشتراك والباقات
                    </Link>
                    <Link
                      role="menuitem"
                      to="/student/notifications"
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <Bell className="w-4 h-4 text-slate-400" />
                      {t('nav.notifications')}
                    </Link>
                    <div className="border-t border-slate-100 my-1" />
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-danger-700 hover:bg-danger-50 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      {t('common.logout')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Mobile Compact Top Header (hidden during focused exam/assignment player) */}
        {!isFocusedPlayerRoute && (
          <header className="md:hidden fixed top-0 inset-x-0 z-40 min-h-14 pt-safe backdrop-blur-md bg-surface-card/85 border-b border-border-hairline px-3.5 flex items-center justify-between gap-2 overflow-x-hidden">
            <Link to="/student" className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary-600 text-white font-cairo font-black text-base flex items-center justify-center shrink-0 shadow-[0_3px_10px_-2px_rgba(15,23,42,0.2)]">
                {t('common.brandMonogram')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-black font-cairo text-slate-900 dark:text-slate-100 leading-none">
                    {t('common.brandName')}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-none whitespace-nowrap">
                    · {persona.isFemale ? t('common.femaleStudent') : t('common.student')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                  {user?.fullName || t('nav.sixthScientific')}
                </p>
              </div>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              <LanguageSwitcher className="h-9 px-2.5" />
              <Link
                to="/student/search"
                aria-label={t('nav.globalSearch')}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-surface-subtle active:bg-slate-200/70 transition-colors"
              >
                <Search className="w-[19px] h-[19px]" strokeWidth={1.75} />
              </Link>
              <Link
                to="/student/notifications"
                aria-label={t('nav.notifications')}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-surface-subtle active:bg-slate-200/70 transition-colors relative"
              >
                <div className="relative">
                  <Bell className="w-[19px] h-[19px]" strokeWidth={1.75} />
                  <NotificationBadge className="-top-1.5 -end-1.5 border-2 border-surface-card" />
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(true)}
                aria-label={t('nav.openMenu')}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-800 dark:text-slate-100 bg-surface-subtle hover:bg-slate-200/80 dark:hover:bg-slate-700/80 border border-border-hairline/70 transition-colors"
              >
                <Menu className="w-[19px] h-[19px]" strokeWidth={1.75} />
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
            {!isFocusedPlayerRoute && <OfflineStatusBanner />}
            {!isFocusedPlayerRoute && location.pathname !== '/student/subscription' ? (
              <SubscriptionTrialBanner />
            ) : null}
            <Outlet />
          </div>
        </main>
        <FocusTimerDock />
      </div>

      {/* Mobile Bottom 5-Tab Navigation */}
      {!isFocusedPlayerRoute && (
        <nav
          aria-label={t('nav.bottomNavLabel')}
          className="md:hidden fixed bottom-0 left-0 right-0 backdrop-blur-md bg-surface-card/88 border-t border-border-hairline shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.06)] dark:shadow-[0_-6px_24px_-6px_rgba(0,0,0,0.4)] pb-safe z-40 overflow-x-hidden"
        >
          <div className="grid grid-cols-5 h-[66px] max-w-full px-1">
            {PRIMARY_BOTTOM_ITEMS.map((item) => {
              const active = isBottomItemActive(item);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsDrawerOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'min-w-0 flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors relative px-0.5',
                    active
                      ? 'text-primary-700 dark:text-primary-300 font-bold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-primary-600 dark:bg-primary-400"
                    />
                  )}
                  <span
                    className={cn(
                      'flex items-center justify-center rounded-full px-3 py-1 transition-colors duration-150',
                      active
                        ? 'bg-primary-50 dark:bg-primary-500/15'
                        : 'bg-transparent'
                    )}
                  >
                    <item.icon
                      className="w-[19px] h-[19px]"
                      strokeWidth={active ? 2.2 : 1.75}
                    />
                  </span>
                  <span className="text-[11px] leading-none truncate max-w-full">
                    {t(item.labelKey)}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              aria-expanded={isDrawerOpen}
              className={cn(
                'min-w-0 flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors relative px-0.5 cursor-pointer',
                isMoreTabActive
                  ? 'text-primary-700 dark:text-primary-300 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              {isMoreTabActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-primary-600 dark:bg-primary-400"
                />
              )}
              <span
                className={cn(
                  'flex items-center justify-center rounded-full px-3 py-1 transition-colors duration-150',
                  isMoreTabActive
                    ? 'bg-primary-50 dark:bg-primary-500/15'
                    : 'bg-transparent'
                )}
              >
                <LayoutGrid
                  className="w-[19px] h-[19px]"
                  strokeWidth={isMoreTabActive ? 2.2 : 1.75}
                />
              </span>
              <span className="text-[11px] leading-none truncate max-w-full">{t('nav.menu')}</span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile Full Grouped Drawer Sheet */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={t('nav.fullMenuDialog')}>
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[86vw] max-w-sm h-full bg-surface-card shadow-2xl flex flex-col me-auto border-e border-border-hairline">
            <div className="p-4 border-b border-border-hairline flex items-center justify-between gap-3 bg-primary-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-primary-600 text-white font-cairo font-black text-lg flex items-center justify-center shrink-0">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <p className="font-bold font-cairo text-slate-900 text-sm truncate">
                    {user?.fullName || t('nav.miyarStudent')}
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
                aria-label={t('nav.closeMenu')}
                className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <h2 className="px-3.5 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500 tracking-wide">
                    {t(group.titleKey)}
                  </h2>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = isItemActive(item);
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => setIsDrawerOpen(false)}
                          className={cn(
                            'relative flex items-center justify-between gap-3 px-3.5 min-h-[46px] rounded-xl text-sm transition-colors',
                            active
                              ? 'bg-primary-50 text-primary-700 font-bold dark:bg-primary-500/15 dark:text-primary-300'
                              : 'text-slate-700 dark:text-slate-200 font-medium hover:bg-surface-subtle active:bg-slate-100'
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute start-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-e-full bg-primary-600 dark:bg-primary-400"
                            />
                          )}
                          <div className="flex items-center gap-3 min-w-0">
                            <item.icon
                              strokeWidth={active ? 2.15 : 1.75}
                              className={cn(
                                'w-5 h-5 shrink-0',
                                active ? 'text-primary-600 dark:text-primary-400' : 'text-slate-400 dark:text-slate-500'
                              )}
                            />
                            <span className="truncate">{t(item.labelKey)}</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="space-y-1 pt-2 border-t border-border-hairline/70">
                <h2 className="px-3.5 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500 tracking-wide">
                  {t('nav.groups.account')}
                </h2>
                {UTILITY_ITEMS.map((item) => {
                  const active = isItemActive(item);
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setIsDrawerOpen(false)}
                      className={cn(
                        'relative flex items-center justify-between gap-3 px-3.5 min-h-[46px] rounded-xl text-sm transition-colors',
                        active
                          ? 'bg-primary-50 text-primary-700 font-bold dark:bg-primary-500/15 dark:text-primary-300'
                          : 'text-slate-700 dark:text-slate-200 font-medium hover:bg-surface-subtle active:bg-slate-100'
                      )}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-e-full bg-primary-600 dark:bg-primary-400"
                        />
                      )}
                      <div className="flex items-center gap-3 min-w-0">
                        <item.icon
                          strokeWidth={active ? 2.15 : 1.75}
                          className={cn(
                            'w-5 h-5 shrink-0',
                            active ? 'text-primary-600 dark:text-primary-400' : 'text-slate-400 dark:text-slate-500'
                          )}
                        />
                        <span className="truncate">{t(item.labelKey)}</span>
                      </div>
                      {item.path === '/student/notifications' && (
                        <NotificationBadge className="static translate-x-0 translate-y-0" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 border-t border-border-hairline bg-slate-50/70 pb-safe space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-slate-600">{t('common.languageLabel')}</span>
                <LanguageSwitcher variant="full" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 rounded-xl bg-white border border-danger-200 text-danger-700 font-bold text-sm hover:bg-danger-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t('common.logout')}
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
                {t('common.brandMonogram')}
              </div>
              <h2 className="text-xl font-black text-slate-900">
                {t('auth.selectGenderTitle')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-tajawal">
                {t('auth.selectGenderDesc')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handlePickOnboardingGender('male')}
                className={cn(
                  'min-h-[112px] p-4 rounded-2xl border-2 text-start transition-all flex flex-col justify-between gap-2',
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
                  <div className="font-black text-base text-slate-900">{t('auth.maleOption')}</div>
                  <div className="text-[11px] text-slate-600 font-tajawal mt-0.5">
                    {t('auth.maleOptionDesc')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handlePickOnboardingGender('female')}
                className={cn(
                  'min-h-[112px] p-4 rounded-2xl border-2 text-start transition-all flex flex-col justify-between gap-2',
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
                  <div className="font-black text-base text-slate-900">{t('auth.femaleOption')}</div>
                  <div className="text-[11px] text-slate-600 font-tajawal mt-0.5">
                    {t('auth.femaleOptionDesc')}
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
                  {t('auth.savingPreference')}
                </>
              ) : (
                t('auth.savePreference')
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
