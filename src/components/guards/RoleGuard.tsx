import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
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

export function RoleGuard({ children, allowedRoles }: RoleGuardProps) {
  const { user, isAuthenticated, isLoading } = useAuthStore();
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
  const { isAuthenticated, isLoading } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#F8F7FC] text-[#4E4A6E] font-cairo">جاري التحميل...</div>;
  }

  if (!isAuthenticated) {
    const loginPath = getLoginRedirectForPath(location.pathname);
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
