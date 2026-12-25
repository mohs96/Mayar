import React, { useState } from 'react';
import { KeyRound, AlertCircle, CheckCircle2 } from 'lucide-react';
import { UserRole } from '../../types';
import { useTranslation } from '../../i18n';

export function shouldUseDirectRedirect(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|Bytedance|Twitter|WhatsApp|Telegram|;\s*wv\)/i.test(
    ua
  );
}

export function getRoleHomePath(role?: UserRole | string): string {
  if (role === 'student') return '/student';
  if (role === 'parent') return '/parent';
  if (role === 'supervisor') return '/supervisor';
  if (role === 'teacher') return '/admin/teacher-dashboard';
  return '/admin';
}

export function isStaffRole(role?: UserRole | string): boolean {
  return (
    role === 'teacher' ||
    role === 'supervisor' ||
    role === 'editor' ||
    role === 'admin' ||
    role === 'super_admin'
  );
}

export function formatFirebaseAuthError(
  err: any,
  mode: 'signin' | 'register' | 'reset',
  t: (key: string, params?: Record<string, string | number>) => string
): { message: string; isCredentialError: boolean } {
  const code = String(err?.code || '');

  if (mode === 'reset') {
    if (code === 'auth/user-not-found') {
      return { message: t('auth.resetUserNotFound'), isCredentialError: false };
    }
    if (code === 'auth/invalid-email') {
      return { message: t('auth.invalidEmailError'), isCredentialError: false };
    }
    if (code === 'auth/too-many-requests') {
      return { message: t('auth.tooManyRequestsError'), isCredentialError: false };
    }
    return { message: t('auth.resetFailed'), isCredentialError: false };
  }

  if (mode === 'register') {
    if (code === 'auth/email-already-in-use') {
      return { message: t('auth.emailInUseError'), isCredentialError: false };
    }
    if (code === 'auth/weak-password') {
      return { message: t('auth.weakPasswordError'), isCredentialError: false };
    }
    if (code === 'auth/invalid-email') {
      return { message: t('auth.invalidEmailError'), isCredentialError: false };
    }
    if (code === 'auth/too-many-requests') {
      return { message: t('auth.tooManyRequestsError'), isCredentialError: false };
    }
    return {
      message: err?.message || t('auth.registerFailedError'),
      isCredentialError: false,
    };
  }

  if (code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
    return { message: t('auth.invalidCredentialError'), isCredentialError: true };
  }
  if (code === 'auth/wrong-password') {
    return { message: t('auth.wrongPasswordError'), isCredentialError: false };
  }
  if (code === 'auth/too-many-requests') {
    return { message: t('auth.tooManyRequestsError'), isCredentialError: false };
  }
  if (code === 'auth/invalid-email') {
    return { message: t('auth.invalidEmailError'), isCredentialError: false };
  }
  return {
    message: err?.message || t('auth.loginFailedError'),
    isCredentialError: false,
  };
}

export function PortalBrandMark({
  variant = 'light',
  size = 'md',
}: {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  const textColor = variant === 'dark' ? 'text-[#F8F7FC]' : 'text-[#1E1B3A]';
  const fallbackBg =
    variant === 'dark'
      ? 'bg-[#2A214D] border-[#8B85C9]/35'
      : 'bg-[#4D3C82] border-[#8B85C9]/40';

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      {!imgFailed ? (
        <img
          src="/logo.png"
          alt="شعار مِعيار"
          onError={() => setImgFailed(true)}
          className={`${dim} rounded-xl object-contain shrink-0`}
          referrerPolicy="no-referrer"
        />
      ) : (
        <span
          className={`${dim} rounded-xl border ${fallbackBg} flex items-center justify-center shrink-0`}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className="w-5 h-5"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M6 24V10L16 19L26 10V24"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="9" r="2.2" fill="#F0B775" />
          </svg>
        </span>
      )}
      <span className={`font-cairo font-black text-xl tracking-tight whitespace-nowrap shrink-0 ${textColor}`}>
        مِعيار
      </span>
    </span>
  );
}

export function GoogleIcon({ className = 'w-4 h-4 shrink-0' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

interface PasswordResetModalProps {
  open: boolean;
  email: string;
  onEmailChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  isResetting: boolean;
  error: string;
  success: string;
  variant?: 'light' | 'dark';
}

export function PasswordResetModal({
  open,
  email,
  onEmailChange,
  onSubmit,
  onClose,
  isResetting,
  error,
  success,
  variant = 'light',
}: PasswordResetModalProps) {
  const { t } = useTranslation();
  if (!open) return null;

  const isDark = variant === 'dark';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-reset-title"
    >
      <div
        className={`w-full max-w-sm rounded-2xl p-6 shadow-2xl border space-y-4 ${
          isDark
            ? 'bg-[#1F183B] border-[#8B85C9]/30 text-[#F8F7FC]'
            : 'bg-white border-[#DDD9EE] text-[#1E1B3A]'
        }`}
      >
        <div className="text-center space-y-1.5">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-2 ${
              isDark
                ? 'bg-[#F0B775]/15 text-[#F0B775] border border-[#F0B775]/30'
                : 'bg-[#FDF5EA] text-[#B46914] border border-[#F0B775]/60'
            }`}
          >
            <KeyRound className="w-5 h-5" />
          </div>
          <h2 id="password-reset-title" className="text-lg font-black font-cairo">
            {t('auth.resetTitle')}
          </h2>
          <p className={`text-xs leading-relaxed ${isDark ? 'text-[#B8B2D8]' : 'text-[#5E597D]'}`}>
            {t('auth.resetDesc')}
          </p>
        </div>

        {error && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              isDark
                ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              isDark
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              className={`block text-xs font-bold ${isDark ? 'text-[#DDD8F3]' : 'text-[#353057]'}`}
            >
              {t('auth.email')}
            </label>
            <input
              type="email"
              dir="ltr"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              required
              className={`w-full h-11 px-3.5 rounded-xl border text-sm text-left outline-none transition-colors ${
                isDark
                  ? 'bg-[#141026] border-[#8B85C9]/30 text-white placeholder:text-[#777294] focus:border-[#F0B775]'
                  : 'bg-[#F8F7FC] border-[#DDD9EE] text-[#1E1B3A] placeholder:text-[#8E89AD] focus:border-[#4D3C82]'
              }`}
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={`flex-1 min-h-[42px] rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                isDark
                  ? 'border-[#8B85C9]/30 text-[#DDD8F3] hover:bg-white/5'
                  : 'border-[#DDD9EE] text-[#4E4A6E] hover:bg-[#F3F1FA]'
              }`}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isResetting}
              className={`flex-1 min-h-[42px] rounded-xl text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer ${
                isDark
                  ? 'bg-[#F0B775] hover:bg-[#e8a85e] text-[#1E1B3A]'
                  : 'bg-[#4D3C82] hover:bg-[#3A2C66] text-white'
              }`}
            >
              {isResetting ? t('auth.resetSending') : t('auth.resetSendBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
