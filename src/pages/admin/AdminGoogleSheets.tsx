import React, { useState, useEffect } from 'react';
import { User } from 'firebase/auth';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  Loader2,
  Database,
  ShieldCheck,
  FileSpreadsheet,
  XCircle,
  Settings,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
  Key,
  RefreshCw,
  HardDrive,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { firebaseConfig } from '../../firebase/config';
import { useAuthStore } from '../../store/authStore';
import {
  disconnectGoogleWorkspace,
  getWorkspaceAccessToken,
  initGoogleWorkspaceAuth,
  setManualWorkspaceAccessToken,
  signInWithGoogleWorkspace,
  verifyAndSetManualWorkspaceToken,
  verifyGoogleDriveAccess,
  WorkspaceScopeMode,
} from '../../services/googleWorkspaceService';
import {
  GapiAndOAuthDiagnostics,
  runGapiAndFirebaseOAuthDiagnostics,
} from '../../services/googleGapiService';

export const initGoogleAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => initGoogleWorkspaceAuth(onAuthSuccess, onAuthFailure);

export const googleSignIn = async (
  scopeMode: WorkspaceScopeMode = 'drive',
  options?: { switchAccount?: boolean; forceConsent?: boolean }
): Promise<{ user: any; accessToken: string } | null> =>
  signInWithGoogleWorkspace({
    scopeMode,
    forceAccountSelect: true,
    switchAccount: options?.switchAccount,
    forceConsent: options?.forceConsent,
  });

export const setManualAccessToken = (token: string | null) =>
  setManualWorkspaceAccessToken(token);

export const getAccessToken = async (): Promise<string | null> =>
  getWorkspaceAccessToken();

export function AdminGoogleSheets() {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [googleUser, setGoogleUser] = useState<any>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [authError, setAuthError] = useState<{
    type: 'unauthorized-domain' | 'popup-closed' | 'other';
    message: string;
  } | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualTokenInput, setManualTokenInput] = useState('');
  const [isVerifyingManualToken, setIsVerifyingManualToken] = useState(false);
  const [manualTokenError, setManualTokenError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<GapiAndOAuthDiagnostics | null>(null);
  useAuthStore();

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const firebaseConsoleUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
  const consentScreenUrl = `https://console.cloud.google.com/apis/credentials/consent?project=${firebaseConfig.projectId}`;
  const credentialsUrl = `https://console.cloud.google.com/apis/credentials?project=${firebaseConfig.projectId}`;
  const pickerApiUrl = `https://console.cloud.google.com/apis/library/picker.googleapis.com?project=${firebaseConfig.projectId}`;

  useEffect(() => {
    void runGapiAndFirebaseOAuthDiagnostics().then(setDiagnostics);
    const unsubscribe = initGoogleAuth(
      (u, t) => {
        setGoogleUser(u);
        setToken(t);
        setNeedsAuth(false);
      },
      () => {
        setToken(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleLogin = async (
    scopeMode: WorkspaceScopeMode = 'drive',
    options?: { switchAccount?: boolean }
  ) => {
    setIsLoggingIn(true);
    setTestResult(null);
    setAuthError(null);
    try {
      const result = await googleSignIn(scopeMode, options);
      if (result) {
        setToken(result.accessToken);
        setGoogleUser(result.user);
        setNeedsAuth(false);
        setAuthError(null);
      }
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (
        code === 'auth/unauthorized-domain' ||
        msg.includes('auth/unauthorized-domain')
      ) {
        setAuthError({
          type: 'unauthorized-domain',
          message:
            'النطاق الحالي للتطبيق غير مضاف في قائمة المجالات المعتمدة (Authorized Domains) في Firebase Console.',
        });
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError({
          type: 'popup-closed',
          message:
            'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية. إذا ظهرت رسالة "لم تثبت شركة Google ملكية هذا التطبيق"، راجع إرشادات الحل أدناه.',
        });
      } else if (code === 'auth/popup-blocked') {
        setAuthError({
          type: 'other',
          message:
            'قام المتصفح بحظر النافذة المنبثقة. اسمح بالنوافذ المنبثقة أو استخدم الربط اليدوي عبر Access Token.',
        });
      } else {
        setAuthError({
          type: 'other',
          message: msg || 'حدث خطأ أثناء الاتصال بحساب Google.',
        });
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleCopyDomain = () => {
    if (navigator.clipboard && currentHostname) {
      navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 3000);
    }
  };

  const handleVerifyManualToken = async () => {
    const trimmed = manualTokenInput.trim();
    if (!trimmed) {
      setManualTokenError('يرجى إدخال Access Token صالح');
      return;
    }

    setIsVerifyingManualToken(true);
    setManualTokenError(null);
    try {
      const info = await verifyAndSetManualWorkspaceToken(trimmed, true);
      setToken(trimmed);
      setGoogleUser(info);
      setNeedsAuth(false);
      setAuthError(null);
      setManualTokenInput('');
      setShowManualInput(false);
    } catch (err: any) {
      setManualTokenError(err?.message || 'فشل التحقق من Access Token');
    } finally {
      setIsVerifyingManualToken(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleWorkspace(false);
    setToken(null);
    setGoogleUser(null);
    setNeedsAuth(true);
    setTestResult(null);
    setAuthError(null);
  };

  const testConnection = async () => {
    if (!token) return;
    setIsTesting(true);
    setTestResult(null);
    try {
      const verification = await verifyGoogleDriveAccess({
        accessToken: token,
        autoClearOnInvalid: true,
      });

      if (verification.authorized) {
        const ttlMin =
          verification.expiresInSeconds !== null
            ? ` (صلاحية الرمز المتبقية: ${Math.max(1, Math.round(verification.expiresInSeconds / 60))} دقيقة)`
            : '';
        setTestResult({
          ok: true,
          message: `${verification.message}${ttlMin}`,
        });
      } else {
        if (verification.requiresReauth) {
          setToken(null);
          setNeedsAuth(true);
        }
        setTestResult({
          ok: false,
          message: verification.message,
        });
      }
    } catch (e: any) {
      setTestResult({
        ok: false,
        message: e?.message || 'تعذر التحقق من الاتصال بخدمات Google Drive / Sheets.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">
          ربط Google Workspace (Google Drive & Sheets)
        </h1>
        <p className="text-slate-600 mt-1">
          ربط حساب Google لاستيراد ملفات المناهج والكتب المدرسية من Google Drive واستيراد بيانات الطلاب من Google Sheets.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-blue-600" />
            <FileSpreadsheet className="w-5 h-5 text-success-600" />
            حالة الاتصال بخدمات Google Workspace
          </CardTitle>
          <CardDescription>
            يُخزَّن رمز الجلسة المؤقت في الذاكرة فقط أثناء عملك ويُمسح تلقائياً عند تسجيل الخروج لضمان أمان حسابك.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {needsAuth ? (
            <div className="space-y-6">
              <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-100 px-4">
                <Database className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                <h3 className="text-lg font-bold text-slate-800 mb-2">غير متصل حالياً</h3>
                <p className="text-slate-500 mb-6 max-w-md mx-auto text-sm">
                  قم بربط حساب جوجل الخاص بك للتمكن من استيراد المناهج وملفات PDF من Google Drive وكذلك استيراد الطلاب من Google Sheets.
                </p>

                <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3">
                  <button
                    onClick={() => handleLogin('drive')}
                    disabled={isLoggingIn}
                    className="bg-white border border-slate-300 rounded-lg shadow-sm hover:bg-slate-50 transition-colors flex items-center h-11 px-4 cursor-pointer disabled:opacity-50 text-slate-700 font-medium text-sm gap-3"
                  >
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-5 h-5 block"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                    <span>
                      {isLoggingIn ? 'جاري فتح نافذة الاتصال...' : 'Sign in with Google (Drive)'}
                    </span>
                  </button>

                  <Button
                    variant="outline"
                    onClick={() => handleLogin('workspace')}
                    disabled={isLoggingIn}
                    className="gap-2 h-11 text-sm border-slate-200 text-slate-700"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    ربط Drive + Sheets معاً
                  </Button>

                  <Button
                    variant="outline"
                    onClick={() => handleLogin('drive', { switchAccount: true })}
                    disabled={isLoggingIn}
                    className="gap-2 h-11 text-sm border-slate-200 text-slate-700"
                  >
                    <RefreshCw className="w-4 h-4 text-indigo-600" />
                    ربط حساب Drive آخر
                  </Button>

                  <Button
                    variant="outline"
                    onClick={() => setShowManualInput(!showManualInput)}
                    className="gap-2 h-11 text-sm border-slate-200 text-slate-700"
                  >
                    <Key className="w-4 h-4 text-slate-500" />
                    ربط يدوي عبر Access Token
                  </Button>
                </div>

                <div className="mt-5 max-w-xl mx-auto p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2.5 text-right">
                  <div className="font-bold flex items-center gap-1.5 text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    حل مشكلة "لم تثبت شركة Google ملكية هذا التطبيق":
                  </div>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    تم اعتماد صلاحية <code className="font-mono">drive.file</code> غير الحساسة وتهيئة <code className="font-mono">gapi.client</code> ومنتقي Google الرسمي. لإزالة شاشة التحذير نهائياً، افتح إعدادات شاشة الموافقة لمشروع <code className="font-mono">{firebaseConfig.projectId}</code> واختر <strong>Publish App</strong> (أو أضف إيميلك في <strong>Test users</strong>) وتأكد من تفعيل <strong>Google Picker API</strong>.
                  </p>
                  {diagnostics && (
                    <div className="bg-white rounded-lg border border-amber-200/80 p-2.5 text-[11px] text-slate-700 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">حالة إعدادات Firebase و gapi:</span>
                        <span
                          className={
                            diagnostics.firebaseConfigStatus.valid && diagnostics.gapiClientReady
                              ? 'text-emerald-700 font-bold'
                              : 'text-amber-700 font-bold'
                          }
                        >
                          {diagnostics.firebaseConfigStatus.valid && diagnostics.gapiClientReady
                            ? 'صحيحة ومتوافقة ✓'
                            : 'يرجى المراجعة'}
                        </span>
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 break-all" dir="ltr">
                        oAuthClientId: {diagnostics.firebaseConfigStatus.oAuthClientId || 'غير مضبوط'}
                      </div>
                      <div className="flex flex-wrap gap-3 text-[10px] text-slate-600">
                        <span>تطابق المشروع ({diagnostics.firebaseConfigStatus.projectNumber}): {diagnostics.firebaseConfigStatus.clientIdMatchesProject ? '✓' : '✗'}</span>
                        <span>gapi.client: {diagnostics.gapiClientReady ? '✓' : '✗'}</span>
                        <span>Drive v3: {diagnostics.gapiDriveReady ? '✓' : '•'}</span>
                        <span>Picker: {diagnostics.pickerReady ? '✓' : '✗'}</span>
                        <span>GIS: {diagnostics.gisReady ? '✓' : '✗'}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-4 pt-0.5">
                    <a
                      href={consentScreenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                    >
                      شاشة الموافقة (OAuth Consent) <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={credentialsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:underline"
                    >
                      بيانات اعتماد العميل (Credentials) <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={pickerApiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      تفعيل Google Picker API <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>

              {authError?.type === 'unauthorized-domain' && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-4 text-amber-950">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-amber-100 rounded-xl text-amber-700 shrink-0 mt-0.5">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="font-bold text-base text-amber-900 font-cairo">
                        النطاق الحالي غير مصرح به في إعدادات Firebase (auth/unauthorized-domain)
                      </h4>
                      <p className="text-sm text-amber-800 leading-relaxed">
                        أضف النطاق الحالي إلى قائمة <strong>Authorized Domains</strong> في وحدة تحكم Firebase ليعمل تسجيل الدخول بحساب Google.
                      </p>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-amber-200/80 p-3.5 space-y-3">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      النطاق المطلوب إضافته (Current Hostname):
                    </div>
                    <div className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 font-mono text-sm text-slate-800 break-all">
                      <span>{currentHostname}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleCopyDomain}
                        className="shrink-0 gap-1 text-xs h-8 text-primary-600 hover:text-primary-700 hover:bg-primary-50"
                      >
                        {copiedDomain ? (
                          <Check className="w-3.5 h-3.5 text-success-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedDomain ? 'تم النسخ' : 'نسخ النطاق'}
                      </Button>
                    </div>

                    <div className="pt-2 text-xs text-slate-600 space-y-1.5">
                      <p>
                        افتح إعدادات المصادقة للمشروع:{' '}
                        <a
                          href={firebaseConsoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary-600 font-bold hover:underline inline-flex items-center gap-1"
                        >
                          صفحة إعدادات Firebase <ExternalLink className="w-3 h-3" />
                        </a>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <Button
                      onClick={() => handleLogin('drive')}
                      disabled={isLoggingIn}
                      className="bg-amber-600 hover:bg-amber-700 text-white text-xs gap-2"
                      size="sm"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoggingIn ? 'animate-spin' : ''}`} />
                      إعادة محاولة الاتصال
                    </Button>
                  </div>
                </div>
              )}

              {authError && authError.type !== 'unauthorized-domain' && (
                <div className="p-4 bg-danger-50 text-danger-700 rounded-xl border border-danger-100 text-sm flex items-center gap-2">
                  <XCircle className="w-5 h-5 shrink-0" />
                  <span>{authError.message}</span>
                </div>
              )}

              {showManualInput && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                      <Key className="w-4 h-4 text-primary-600" />
                      الربط المباشر باستخدام Google Access Token
                    </h4>
                    <button
                      onClick={() => setShowManualInput(false)}
                      className="text-xs text-slate-400 hover:text-slate-600"
                    >
                      إلغاء
                    </button>
                  </div>

                  {manualTokenError && (
                    <div className="p-2.5 bg-danger-50 text-danger-700 rounded-lg text-xs font-medium">
                      {manualTokenError}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="ya29.a0..."
                      value={manualTokenInput}
                      onChange={(e) => setManualTokenInput(e.target.value)}
                      dir="ltr"
                      className="text-left font-mono text-xs flex-1"
                    />
                    <Button
                      onClick={handleVerifyManualToken}
                      disabled={isVerifyingManualToken || !manualTokenInput.trim()}
                      className="gap-2 shrink-0 text-xs h-10"
                    >
                      {isVerifyingManualToken ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      تحقق وتفعيل
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-success-50 border border-success-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shadow-sm border border-success-100 overflow-hidden">
                    {googleUser?.photoURL ? (
                      <img
                        src={googleUser.photoURL}
                        alt="Profile"
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      <ShieldCheck className="w-6 h-6 text-success-600" />
                    )}
                  </div>
                  <div>
                    <h3 className="font-bold text-success-900 flex items-center gap-2">
                      متصل بـ Google Drive و Google Sheets <CheckCircle2 className="w-4 h-4" />
                    </h3>
                    <p className="text-sm text-success-700">
                      {googleUser?.email || 'حساب Google متصل'}
                    </p>
                    {googleUser?.displayName && (
                      <p className="text-xs text-success-600 mt-0.5">{googleUser.displayName}</p>
                    )}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDisconnect}
                  className="text-danger-600 border-danger-200 hover:bg-danger-50"
                >
                  قطع الاتصال
                </Button>
              </div>

              <div className="pt-4 border-t border-success-200/50 flex flex-wrap gap-3">
                <Button
                  onClick={testConnection}
                  disabled={isTesting}
                  className="bg-success-600 hover:bg-success-700 gap-2 text-xs"
                >
                  {isTesting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Settings className="w-4 h-4" />
                  )}{' '}
                  اختبار الاتصال بـ Google Drive
                </Button>

                <Link to="/admin/content-studio">
                  <Button variant="outline" className="gap-2 text-xs bg-white">
                    <BookOpen className="w-4 h-4 text-indigo-600" />
                    رفع الكتب والفصول من Drive
                  </Button>
                </Link>

                <Link to="/admin/curriculum">
                  <Button variant="outline" className="gap-2 text-xs bg-white">
                    <Sparkles className="w-4 h-4 text-sky-600" />
                    استخراج هيكل المنهج من Drive
                  </Button>
                </Link>
              </div>

              {testResult && (
                <p
                  className={`text-xs font-bold bg-white px-3.5 py-2 rounded-xl border ${
                    testResult.ok
                      ? 'text-success-800 border-success-200'
                      : 'text-danger-800 border-danger-200'
                  }`}
                >
                  {testResult.message}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
