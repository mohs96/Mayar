import React from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import { useAuthStore } from '../store/authStore';
import { LogOut, Users } from 'lucide-react';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { useTranslation } from '../i18n';

export function ParentLayout() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { t } = useTranslation();

  const handleLogout = async () => {
    try {
      await signOut(auth);
      logout();
      navigate('/login');
    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-hidden">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 pt-safe print:hidden">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-600 text-white flex items-center justify-center font-bold font-cairo shrink-0">
              {t('common.brandMonogram')}
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-bold font-cairo text-slate-900 truncate">
                {t('parent.portalTitle')}
              </h1>
              <p className="text-[11px] text-slate-500 hidden sm:block truncate">
                {t('parent.portalSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LanguageSwitcher />
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg">
              <Users className="w-4 h-4 text-primary-600" />
              <span className="font-bold text-slate-800">{user?.fullName || user?.email}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 min-h-[44px] text-xs font-bold text-red-600 hover:bg-red-50 px-3 py-2 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t('common.logout')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3.5 sm:px-6 py-5 sm:py-6 min-w-0">
        <Outlet />
      </main>
    </div>
  );
}
