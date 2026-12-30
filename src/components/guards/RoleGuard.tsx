import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../../firebase/config';
import { clearCachedAuthProfile } from '../../lib/authPersistence';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthStore } from '../../store/authStore';

interface RoleGuardProps {
  children: React.ReactNode;
  allowedRoles: string[];
}

function getLoginRedirectForPath(pathname: string): string {
  if (pathname.startsWith('/admin') || pathname.startsWith('/supervisor')) {
    return '/login/staff';
  }
  if (pathname.startsWith('/parent')) {
    return '/login/parent';
  }
  return '/login';
}

function TransientAuthRetry({ message }: { message: string | null }) {
  const { refreshUser } = useAuth();
  const { logout } = useAuthStore();
  const [retrying, setRetrying] = React.useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await refreshUser();
    } finally {
      setRetrying(false);
    }
  };

  const handleSignOut = async () => {
    clearCachedAuthProfile();
    await signOut(auth).catch(() => {});
    logout();
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen flex items-center justify-center bg-[#F8F7FC] p-4 font-cairo"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#DCD6F0] bg-white p-6 text-center shadow-sm space-y-4">
        <h2 className="text-base font-bold text-[#2D2352]">تعذر التحقق من الاتصال مؤقتاً</h2>
        <p className="text-xs leading-relaxed text-[#5E5875]">
          {message || 'جلستك ما زالت محفوظة. تحقق من اتصال الإنترنت ثم أعد المحاولة.'}
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetry()}
            className="w-full rounded-xl bg-[#4D3C82] py-2.5 text-sm font-bold text-white hover:bg-[#3F306E] disabled:opacity-60"
          >
            {retrying ? 'جاري إعادة المحاولة...' : 'إعادة المحاولة'}
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full rounded-xl border border-[#D8D2EB] py-2 text-xs font-bold text-[#4D3C82] hover:bg-[#F3F0FA]"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    </div>
  );
}

export function RoleGuard({ children, allowedRoles }: RoleGuardProps) {
  const { user, isAuthenticated, isLoading, isTransientError, authError } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8F7FC] text-[#4E4A6E] font-cairo">
        <div className="w-8 h-8 rounded-full border-2 border-[#4D3C82] border-t-transparent animate-spin" />
        <span className="text-sm font-semibold">جاري التحميل...</span>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    if (isTransientError && auth.currentUser) {
      return <TransientAuthRetry message={authError} />;
    }
    const loginPath = getLoginRedirectForPath(location.pathname);
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    if (user.role === 'student') {
      if (user.isActive !== true || user.status === 'suspended' || user.status === 'expired') {
        const reason =
          user.status === 'suspended'
            ? 'suspended'
            : user.status === 'expired'
            ? 'expired'
            : 'activation_required';
        return <Navigate to="/activate" state={{ from: location, reason }} replace />;
      }
      return <Navigate to="/student" replace />;
    }
    if (user.role === 'parent') {
      return <Navigate to="/parent" replace />;
    }
    if (user.role === 'supervisor') {
      return <Navigate to="/supervisor" replace />;
    }
    return <Navigate to="/admin" replace />;
  }

  if (
    user.role === 'student' &&
    (user.isActive !== true || user.status === 'suspended' || user.status === 'expired')
  ) {
    const reason =
      user.status === 'suspended'
        ? 'suspended'
        : user.status === 'expired'
        ? 'expired'
        : 'activation_required';
    return <Navigate to="/activate" state={{ from: location, reason }} replace />;
  }

  return <>{children}</>;
}

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, isTransientError, authError } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F7FC] text-[#4E4A6E] font-cairo">
        جاري التحميل...
      </div>
    );
  }

  if (!isAuthenticated) {
    if (isTransientError && auth.currentUser) {
      return <TransientAuthRetry message={authError} />;
    }
    const loginPath = getLoginRedirectForPath(location.pathname);
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
