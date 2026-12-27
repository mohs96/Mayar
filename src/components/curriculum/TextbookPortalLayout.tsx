import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookCheck,
  Bookmark,
  BookOpen,
  Compass,
  FileText,
  Home,
  Layers,
  Menu,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getSavedTextbookIds,
  subscribeSavedTextbooks,
} from '../../services/universalCurriculumService';

interface TextbookPortalLayoutProps {
  children: React.ReactNode;
  activeTextbookId?: string;
  pageTitle?: string;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string, search: string) => boolean;
  badge?: number;
}

export function TextbookPortalLayout({
  children,
  activeTextbookId,
  pageTitle,
}: TextbookPortalLayoutProps) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [savedCount, setSavedCount] = useState<number>(() => getSavedTextbookIds().length);

  useEffect(() => {
    setSavedCount(getSavedTextbookIds().length);
    return subscribeSavedTextbooks((ids) => setSavedCount(ids.length));
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  const studioUrl = activeTextbookId
    ? `/student/ai-tutor?textbookId=${encodeURIComponent(activeTextbookId)}`
    : '/student/ai-tutor';

  const navItems: NavItem[] = [
    {
      label: 'الرئيسية',
      to: '/',
      icon: Home,
      match: (p) => p === '/',
    },
    {
      label: 'مكتبتي',
      to: '/library?tab=saved',
      icon: Bookmark,
      match: (p, s) => p === '/library' && s.includes('tab=saved'),
      badge: savedCount > 0 ? savedCount : undefined,
    },
    {
      label: 'تصفح المراحل والمواد',
      to: '/library',
      icon: Compass,
      match: (p, s) => p === '/library' && !s.includes('tab=saved'),
    },
    {
      label: 'حلول الكتب الموثّقة',
      to: '/curriculum',
      icon: BookCheck,
      match: (p) =>
        p === '/curriculum' ||
        p.startsWith('/curriculum/textbooks/') ||
        p.startsWith('/curriculum/exercises/'),
    },
    {
      label: 'بطاقات المراجعة',
      to: '/student/flashcards',
      icon: Layers,
      match: (p) => p.startsWith('/student/flashcards'),
    },
    {
      label: 'أدلة المذاكرة',
      to: '/student/curriculum',
      icon: FileText,
      match: (p) => p.startsWith('/student/curriculum'),
    },
    {
      label: 'استوديو مِعيار (NotebookLM)',
      to: studioUrl,
      icon: Sparkles,
      match: (p) => p.startsWith('/student/ai-tutor'),
    },
  ];

  const renderNavContent = () => (
    <div className="flex h-full flex-col bg-[#FFFFFF]">
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#E5E3F0] px-5">
        <Link
          to="/library"
          className="flex items-center gap-2.5 text-[#1F1B30] transition-opacity hover:opacity-85"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4D3C82] text-white">
            <BookOpen className="h-[18px] w-[18px]" />
          </span>
          <div className="leading-tight">
            <span className="block font-cairo text-base font-bold tracking-tight text-[#2B224C]">
              مِعيار
            </span>
            <span className="block text-[11px] font-medium text-[#6B6682]">
              حلول الكتب الموثّقة
            </span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E3F0] text-[#4A4561] transition-colors hover:bg-[#F8F7FC] lg:hidden"
          aria-label="إغلاق القائمة"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="التنقل الرئيسي للمناهج">
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.match(location.pathname, location.search);
            const isStudio = item.label.includes('استوديو مِعيار');
            return (
              <li key={item.to + item.label}>
                <Link
                  to={item.to}
                  className={`group flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#F0EDF8] font-semibold text-[#4D3C82]'
                      : isStudio
                        ? 'mt-2 border border-[#E5E3F0] bg-[#FAF9FE] text-[#3E316A] hover:border-[#C9C2E3] hover:bg-[#F2EFFA]'
                        : 'text-[#4A4561] hover:bg-[#F8F7FC] hover:text-[#2B224C]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                        isActive
                          ? 'text-[#4D3C82]'
                          : isStudio
                            ? 'text-[#8B85C9]'
                            : 'text-[#7A7491] group-hover:text-[#4D3C82]'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined ? (
                    <span className="shrink-0 rounded-md bg-[#EAE6F6] px-1.5 py-0.5 text-[11px] font-bold text-[#4D3C82] tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Quiet Footer Anchor */}
      <div className="shrink-0 border-t border-[#E5E3F0] p-4">
        <Link
          to="/student"
          className="flex items-center justify-between rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3.5 py-2.5 text-xs font-semibold text-[#4D3C82] transition-colors hover:border-[#CFC8E6] hover:bg-[#F2EFFA]"
        >
          <span>بوابة الطالب</span>
          <span aria-hidden="true">←</span>
        </Link>
      </div>
    </div>
  );

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7FC] font-tajawal text-[#1F1B30]">
      {/* Mobile Sticky Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#E5E3F0] bg-[#FFFFFF]/95 px-4 backdrop-blur-sm lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E3F0] bg-[#FFFFFF] text-[#2B224C] hover:bg-[#F8F7FC]"
            aria-label="فتح القائمة"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate font-cairo text-sm font-bold text-[#2B224C]">
            {pageTitle || 'مِعيار · حلول الكتب'}
          </span>
        </div>

        <Link
          to="/library"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#4D3C82] text-white"
          aria-label="مكتبة الكتب"
        >
          <BookOpen className="h-4 w-4" />
        </Link>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#1F1B30]/35 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 right-0 z-10 w-[280px] max-w-[85vw] border-l border-[#E5E3F0] bg-[#FFFFFF] shadow-xl">
            {renderNavContent()}
          </aside>
        </div>
      ) : null}

      {/* Desktop Split Shell */}
      <div className="mx-auto flex min-h-screen w-full max-w-[1600px]">
        {/* Persistent Right Sidebar (RTL) */}
        <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:shrink-0 lg:border-l lg:border-[#E5E3F0]">
          {renderNavContent()}
        </aside>

        {/* Main Content Canvas */}
        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
