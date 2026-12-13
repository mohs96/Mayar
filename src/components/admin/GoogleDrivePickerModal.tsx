import React, { useEffect, useState } from 'react';
import { firebaseConfig } from '../../firebase/config';
import {
  DriveFileItem,
  clearWorkspaceTokenOnly,
  downloadDrivePdfAsFile,
  getCachedWorkspaceUser,
  getRemainingTokenSeconds,
  getWorkspaceAccessToken,
  isDriveFolder,
  isDrivePdf,
  listDriveFiles,
  signInWithGoogleWorkspace,
  verifyAndSetManualWorkspaceToken,
  verifyGoogleDriveAccess,
} from '../../services/googleWorkspaceService';
import { openGoogleDrivePickerWidget } from '../../services/googlePickerService';
import {
  GapiAndOAuthDiagnostics,
  runGapiAndFirebaseOAuthDiagnostics,
} from '../../services/googleGapiService';
import { Button, cn } from '../ui/Button';
import { Input } from '../ui/Input';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  CloudDownload,
  Copy,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Key,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';

interface BreadcrumbNode {
  id: string;
  name: string;
}

interface GoogleDrivePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'single' | 'multiple';
  title?: string;
  subtitle?: string;
  skipDownload?: boolean;
  onFilesImported: (files: File[], driveItems: DriveFileItem[]) => Promise<void> | void;
}

function formatFileSize(bytesStr?: string): string {
  const bytes = Number(bytesStr || 0);
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isTokenOrScopeAuthError(err: any): boolean {
  return (
    err?.status === 401 ||
    err?.code === 'GOOGLE_AUTH_REQUIRED' ||
    err?.code === 'GOOGLE_TOKEN_EXPIRED' ||
    err?.code === 'GOOGLE_SCOPE_INSUFFICIENT'
  );
}

export function GoogleDrivePickerModal({
  isOpen,
  onClose,
  mode,
  title = 'استيراد ملفات المنهج من Google Drive',
  subtitle = 'تصفح مجلدات Google Drive واختر ملفات PDF المطلوب فهرستها واستخراجها.',
  skipDownload = false,
  onFilesImported,
}: GoogleDrivePickerModalProps) {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isUnauthorizedDomain, setIsUnauthorizedDomain] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [workspaceEmail, setWorkspaceEmail] = useState<string | null>(null);

  const [showManualToken, setShowManualToken] = useState(false);
  const [manualTokenInput, setManualTokenInput] = useState('');
  const [isVerifyingManual, setIsVerifyingManual] = useState(false);

  const [driveScope, setDriveScope] = useState<'root' | 'sharedWithMe'>('root');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbNode[]>([
    { id: 'root', name: 'ملفاتي (My Drive)' },
  ]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');

  const [items, setItems] = useState<DriveFileItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedMap, setSelectedMap] = useState<Record<string, DriveFileItem>>({});
  const [isOpeningPicker, setIsOpeningPicker] = useState(false);
  const [pickerStatusNote, setPickerStatusNote] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);

  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id || 'root';
  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const firebaseConsoleUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
  const consentScreenUrl = `https://console.cloud.google.com/apis/credentials/consent?project=${firebaseConfig.projectId}`;
  const pickerApiUrl = `https://console.cloud.google.com/apis/library/picker.googleapis.com?project=${firebaseConfig.projectId}`;
  const credentialsUrl = `https://console.cloud.google.com/apis/credentials?project=${firebaseConfig.projectId}`;
  const [tokenTtlMinutes, setTokenTtlMinutes] = useState<number | null>(null);
  const [diagnostics, setDiagnostics] = useState<GapiAndOAuthDiagnostics | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAuthError(null);
    setIsUnauthorizedDomain(false);
    setLoadError(null);
    setPickerStatusNote(null);
    setSelectedMap({});
    setShowManualToken(false);
    setDriveScope('root');
    setSearchQuery('');
    setActiveSearch('');
    setBreadcrumbs([{ id: 'root', name: 'ملفاتي (My Drive)' }]);

    void runGapiAndFirebaseOAuthDiagnostics().then((diag) => {
      setDiagnostics(diag);
      if (!diag.firebaseConfigStatus.valid && diag.firebaseConfigStatus.issues.length > 0) {
        setAuthError(diag.firebaseConfigStatus.issues[0]);
      }
    });

    getWorkspaceAccessToken().then(async (token) => {
      if (!token) {
        setNeedsAuth(true);
        setItems([]);
        setTokenTtlMinutes(null);
        return;
      }
      const verification = await verifyGoogleDriveAccess({ accessToken: token });
      if (verification.authorized) {
        setNeedsAuth(false);
        setWorkspaceEmail(verification.email || getCachedWorkspaceUser()?.email || null);
        const rem = verification.expiresInSeconds ?? getRemainingTokenSeconds();
        setTokenTtlMinutes(rem !== null ? Math.max(1, Math.round(rem / 60)) : null);
        void fetchFolderContents('root', '');
      } else {
        setNeedsAuth(true);
        setItems([]);
        setTokenTtlMinutes(null);
        if (verification.code !== 'GOOGLE_AUTH_REQUIRED') {
          setAuthError(verification.message);
        }
      }
    });
  }, [isOpen]);

  async function fetchFolderContents(
    folderId: string,
    queryText: string,
    pageToken?: string,
    append = false
  ) {
    setIsLoadingFiles(true);
    setLoadError(null);
    try {
      const res = await listDriveFiles({
        folderId: queryText ? undefined : folderId,
        searchQuery: queryText || undefined,
        pageToken,
      });
      setItems((prev) => (append ? [...prev, ...res.files] : res.files));
      setNextPageToken(res.nextPageToken);
      setNeedsAuth(false);
    } catch (err: any) {
      if (isTokenOrScopeAuthError(err)) {
        clearWorkspaceTokenOnly();
        setNeedsAuth(true);
        setAuthError(err?.message || 'يرجى تسجيل الدخول بحساب Google والموافقة على صلاحية Drive.');
      } else {
        setLoadError(err?.message || 'تعذر تحميل ملفات Google Drive.');
      }
    } finally {
      setIsLoadingFiles(false);
    }
  }

  const handleOpenGooglePicker = async (overrideToken?: string) => {
    setIsOpeningPicker(true);
    setLoadError(null);
    setPickerStatusNote(null);
    try {
      const token = overrideToken || (await getWorkspaceAccessToken());
      if (!token) {
        setNeedsAuth(true);
        setAuthError('انتهت جلسة Google Drive، يرجى تسجيل الدخول مجدداً لفتح منتقي الملفات.');
        return;
      }

      const picked = await openGoogleDrivePickerWidget({
        accessToken: token,
        mode,
        mimeTypes: 'application/pdf',
      });

      if (!picked || picked.length === 0) {
        return;
      }

      setItems((prev) => {
        const byId = new Map<string, DriveFileItem>();
        for (const p of picked) byId.set(p.id, p);
        for (const old of prev) {
          if (!byId.has(old.id)) byId.set(old.id, old);
        }
        return Array.from(byId.values());
      });

      if (mode === 'single') {
        setSelectedMap({ [picked[0].id]: picked[0] });
      } else {
        setSelectedMap((prev) => {
          const next = { ...prev };
          for (const p of picked) next[p.id] = p;
          return next;
        });
      }

      setPickerStatusNote(
        `تم اختيار ${picked.length} ملف PDF من Google Drive — اضغط "استيراد إلى المنصة" للمتابعة.`
      );
    } catch (err: any) {
      setLoadError(
        err?.message ||
          'تعذر تشغيل منتقي Google Drive الرسمي. تأكد من تفعيل Google Picker API في Google Cloud Console.'
      );
    } finally {
      setIsOpeningPicker(false);
    }
  };

  const handleGoogleLogin = async (options?: {
    switchAccount?: boolean;
    forceConsent?: boolean;
  }) => {
    setIsSigningIn(true);
    setAuthError(null);
    setIsUnauthorizedDomain(false);
    setLoadError(null);
    setPickerStatusNote(null);
    try {
      const res = await signInWithGoogleWorkspace({
        scopeMode: 'drive',
        forceAccountSelect: true,
        switchAccount: Boolean(options?.switchAccount),
        forceConsent: Boolean(options?.forceConsent),
      });
      if (res?.accessToken) {
        setNeedsAuth(false);
        setWorkspaceEmail(res.user.email || null);
        setTokenTtlMinutes(
          res.expiresInSeconds !== null ? Math.max(1, Math.round(res.expiresInSeconds / 60)) : null
        );
        const startScope = driveScope === 'sharedWithMe' ? 'sharedWithMe' : 'root';
        setSearchQuery('');
        setActiveSearch('');
        setBreadcrumbs([
          {
            id: startScope,
            name: startScope === 'sharedWithMe' ? 'مشترك معي' : 'ملفاتي (My Drive)',
          },
        ]);
        await fetchFolderContents(startScope, '');
      }
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (code === 'auth/popup-closed-by-user') {
        setAuthError(
          'تم إغلاق نافذة تسجيل الدخول قبل إتمام الربط. إذا ظهرت شاشة "لم تثبت شركة Google ملكية هذا التطبيق"، راجع إرشادات الحل أدناه.'
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'قام المتصفح بحظر النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع أو استخدم خيار الربط اليدوي عبر Access Token أدناه.'
        );
      } else if (code === 'auth/cancelled-popup-request') {
        setAuthError('تم إلغاء الطلب السابق؛ اضغط مجدداً على Sign in with Google لإتمام الربط.');
      } else if (
        code === 'auth/unauthorized-domain' ||
        msg.includes('auth/unauthorized-domain')
      ) {
        setIsUnauthorizedDomain(true);
        setAuthError(
          'النطاق الحالي غير مضاف في Authorized Domains ضمن إعدادات Firebase Authentication.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('تسجيل الدخول بحساب Google غير مفعّل في إعدادات Firebase Authentication.');
      } else if (code === 'GOOGLE_SCOPE_INSUFFICIENT') {
        setAuthError(
          msg ||
            'لم يتم منح صلاحية Google Drive (drive.file). يرجى الموافقة على إذن Google Drive داخل نافذة تسجيل الدخول.'
        );
      } else {
        setAuthError(msg || 'فشل الاتصال بحساب Google Drive.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleManualTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTokenInput.trim()) {
      setAuthError('يرجى إدخال رمز Access Token صالح.');
      return;
    }

    setIsVerifyingManual(true);
    setAuthError(null);
    setIsUnauthorizedDomain(false);
    try {
      const userInfo = await verifyAndSetManualWorkspaceToken(manualTokenInput, true);
      setWorkspaceEmail(userInfo.email || null);
      setManualTokenInput('');
      setShowManualToken(false);
      setNeedsAuth(false);
      const startScope = driveScope === 'sharedWithMe' ? 'sharedWithMe' : 'root';
      setBreadcrumbs([
        {
          id: startScope,
          name: startScope === 'sharedWithMe' ? 'مشترك معي' : 'ملفاتي (My Drive)',
        },
      ]);
      await fetchFolderContents(startScope, '');
    } catch (err: any) {
      setAuthError(err?.message || 'تعذر التحقق من Access Token أو صلاحية Google Drive.');
    } finally {
      setIsVerifyingManual(false);
    }
  };

  const handleCopyDomain = () => {
    if (navigator.clipboard && currentHostname) {
      navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 3000);
    }
  };

  const handleSwitchDriveScope = async (scope: 'root' | 'sharedWithMe') => {
    setDriveScope(scope);
    setSearchQuery('');
    setActiveSearch('');
    const rootNode: BreadcrumbNode = {
      id: scope,
      name: scope === 'sharedWithMe' ? 'مشترك معي' : 'ملفاتي (My Drive)',
    };
    setBreadcrumbs([rootNode]);
    await fetchFolderContents(scope, '');
  };

  const handleOpenFolder = async (folder: DriveFileItem) => {
    setSearchQuery('');
    setActiveSearch('');
    const nextCrumbs = [...breadcrumbs, { id: folder.id, name: folder.name }];
    setBreadcrumbs(nextCrumbs);
    await fetchFolderContents(folder.id, '');
  };

  const handleClickBreadcrumb = async (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setSearchQuery('');
    setActiveSearch('');
    setBreadcrumbs(breadcrumbs.slice(0, index + 1));
    await fetchFolderContents(target.id, '');
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setActiveSearch(q);
    await fetchFolderContents(currentFolderId, q);
  };

  const handleTogglePdfItem = (item: DriveFileItem) => {
    if (!isDrivePdf(item)) return;
    if (mode === 'single') {
      setSelectedMap({ [item.id]: item });
      return;
    }
    setSelectedMap((prev) => {
      const copy = { ...prev };
      if (copy[item.id]) {
        delete copy[item.id];
      } else {
        copy[item.id] = item;
      }
      return copy;
    });
  };

  const handleSelectAllPdfsInView = () => {
    const pdfs = items.filter((it) => !isDriveFolder(it) && isDrivePdf(it));
    if (pdfs.length === 0) return;
    const allSelected = pdfs.every((p) => Boolean(selectedMap[p.id]));
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (allSelected) {
        pdfs.forEach((p) => delete next[p.id]);
      } else {
        pdfs.forEach((p) => {
          next[p.id] = p;
        });
      }
      return next;
    });
  };

  const selectedList = Object.values(selectedMap);

  const handleConfirmImport = async () => {
    if (selectedList.length === 0) return;
    setIsDownloading(true);
    setLoadError(null);
    try {
      const downloadedFiles: File[] = [];
      if (!skipDownload) {
        for (let i = 0; i < selectedList.length; i++) {
          const item = selectedList[i];
          setDownloadProgress({
            current: i + 1,
            total: selectedList.length,
            fileName: item.name,
          });
          const file = await downloadDrivePdfAsFile(item);
          downloadedFiles.push(file);
        }
      }

      await onFilesImported(downloadedFiles, selectedList);
      onClose();
    } catch (err: any) {
      if (isTokenOrScopeAuthError(err)) {
        clearWorkspaceTokenOnly();
        setNeedsAuth(true);
        setAuthError(err?.message || 'انتهت صلاحية الجلسة، أعد تسجيل الدخول بحساب Google.');
      } else {
        setLoadError(err?.message || 'فشل تنزيل ملفات PDF المحددة من Google Drive.');
      }
    } finally {
      setIsDownloading(false);
      setDownloadProgress(null);
    }
  };

  if (!isOpen) return null;

  const visibleFolders = items.filter((it) => isDriveFolder(it));
  const visiblePdfs = items.filter((it) => !isDriveFolder(it) && isDrivePdf(it));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      dir="rtl"
    >
      <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-gradient-to-l from-indigo-900 via-blue-800 to-sky-700 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black font-cairo truncate">{title}</h3>
              <p className="text-xs text-blue-100 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDownloading}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white transition-colors"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {needsAuth ? (
            <div className="py-8 px-4 text-center bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
                <HardDrive className="w-7 h-7 text-blue-600" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h4 className="font-black text-slate-900 font-cairo text-base">
                  اربط حساب Google Drive لاختيار واستيراد ملفات المنهج
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  يستخدم النظام صلاحية <code className="font-mono bg-slate-200/70 px-1 rounded">drive.file</code> الآمنة (غير المقيدة) ومنتقي Google الرسمي للملفات المختارة فقط، دون التأثير على جلسة دخولك كمدير للمنصة.
                </p>
              </div>

              {authError && (
                <div className="max-w-lg mx-auto p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold space-y-2.5 text-right">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                    <span>{authError}</span>
                  </div>

                  {isUnauthorizedDomain && currentHostname && (
                    <div className="bg-white rounded-lg border border-rose-200 p-2.5 space-y-2 text-slate-700 font-normal">
                      <div className="flex items-center justify-between gap-2 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200 font-mono text-[11px] break-all">
                        <span>{currentHostname}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={handleCopyDomain}
                          className="h-7 px-2 text-[11px] shrink-0 gap-1"
                        >
                          {copiedDomain ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedDomain ? 'تم النسخ' : 'نسخ'}
                        </Button>
                      </div>
                      <a
                        href={firebaseConsoleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 font-bold hover:underline inline-flex items-center gap-1 text-[11px]"
                      >
                        فتح إعدادات Authorized Domains في Firebase Console
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="max-w-lg mx-auto p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-950 text-xs space-y-2 text-right">
                <div className="font-black flex items-center gap-1.5 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  هل ظهرت رسالة "لم تثبت شركة Google ملكية هذا التطبيق"؟
                </div>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 leading-relaxed font-medium">
                  <li>
                    تم ضبط النطاق غير الحساس <code className="font-mono">drive.file</code> وإلغاء تمرير النطاقات المقيدة السابقة، مع تهيئة <code className="font-mono">gapi.client</code> ومنتقي الملفات.
                  </li>
                  <li>
                    في Google Cloud Console افتح شاشة الموافقة لمشروع <code className="font-mono">{firebaseConfig.projectId}</code> واختر <strong>Publish App</strong> (أو أضف بريدك في <strong>Test users</strong>).
                  </li>
                  <li>
                    إن ظهرت الشاشة أثناء الاختبار: اضغط <strong>إعدادات متقدمة (Advanced)</strong> ثم <strong>الانتقال إلى ... (غير آمن)</strong>.
                  </li>
                </ol>
                {diagnostics && (
                  <div className="bg-white/90 border border-amber-200/80 rounded-lg p-2.5 text-[11px] text-slate-700 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">فحص Firebase &amp; gapi:</span>
                      <span
                        className={cn(
                          'font-bold',
                          diagnostics.firebaseConfigStatus.valid && diagnostics.gapiClientReady
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        )}
                      >
                        {diagnostics.firebaseConfigStatus.valid && diagnostics.gapiClientReady
                          ? 'جاهز ومتطابق'
                          : 'تحقق من الإعدادات'}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 break-all" dir="ltr">
                      Client ID: {diagnostics.firebaseConfigStatus.oAuthClientId || 'غير مضبوط'} (Project #{diagnostics.firebaseConfigStatus.projectNumber})
                    </div>
                    <div className="flex flex-wrap gap-3 text-[10px] text-slate-600">
                      <span>gapi.client: {diagnostics.gapiClientReady ? '✓' : '✗'}</span>
                      <span>Drive v3: {diagnostics.gapiDriveReady ? '✓' : '•'}</span>
                      <span>Picker: {diagnostics.pickerReady ? '✓' : '✗'}</span>
                      <span>GIS: {diagnostics.gisReady ? '✓' : '✗'}</span>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href={consentScreenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                  >
                    إعداد شاشة الموافقة (OAuth Consent)
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={credentialsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:underline"
                  >
                    فحص Client ID والنطاقات
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={pickerApiUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                  >
                    تفعيل Google Picker API
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => handleGoogleLogin()}
                  disabled={isSigningIn}
                  className="bg-white border border-slate-300 rounded-lg shadow-xs hover:bg-slate-50 transition-colors flex items-center h-11 px-5 cursor-pointer disabled:opacity-50 text-slate-700 font-semibold text-sm gap-3"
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
                    {isSigningIn ? 'جاري الاتصال بحساب Google...' : 'Sign in with Google'}
                  </span>
                </button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleGoogleLogin({ switchAccount: true })}
                  disabled={isSigningIn}
                  className="h-11 px-4 text-xs gap-2 border-slate-300 text-slate-700"
                >
                  <Users className="w-4 h-4 text-indigo-600" />
                  ربط حساب Drive آخر
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowManualToken((prev) => !prev)}
                  className="h-11 px-4 text-xs gap-2 border-slate-300 text-slate-700"
                >
                  <Key className="w-4 h-4 text-slate-500" />
                  ربط يدوي عبر Access Token
                </Button>
              </div>

              {showManualToken && (
                <form
                  onSubmit={handleManualTokenSubmit}
                  className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-right"
                >
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-blue-600" />
                    أدخل رمز OAuth Access Token بصلاحية drive.file أو drive.readonly
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      value={manualTokenInput}
                      onChange={(e) => setManualTokenInput(e.target.value)}
                      placeholder="ya29.a0..."
                      dir="ltr"
                      className="text-left font-mono text-xs flex-1"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isVerifyingManual || !manualTokenInput.trim()}
                      className="text-xs h-10 px-4 gap-1.5"
                    >
                      {isVerifyingManual ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      تحقق وربط
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <>
              {/* Toolbar: Scope Tabs + Search + Account Badge */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleSwitchDriveScope('root')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors',
                      driveScope === 'root'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
                    ملفاتي (My Drive)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchDriveScope('sharedWithMe')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors',
                      driveScope === 'sharedWithMe'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    مشترك معي
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {workspaceEmail && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{workspaceEmail}</span>
                      {tokenTtlMinutes !== null && (
                        <span className="text-[10px] font-medium text-emerald-700/80">
                          • صالح {tokenTtlMinutes} د
                        </span>
                      )}
                    </span>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleOpenGooglePicker()}
                    disabled={isOpeningPicker}
                    className="h-8 text-[11px] gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold"
                  >
                    {isOpeningPicker ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    منتقي Google Drive الرسمي
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => fetchFolderContents(currentFolderId, activeSearch)}
                    disabled={isLoadingFiles}
                    className="h-8 text-[11px] gap-1"
                  >
                    <RefreshCw className={cn('w-3 h-3', isLoadingFiles && 'animate-spin')} />
                    تحديث
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleGoogleLogin({ switchAccount: true })}
                    disabled={isSigningIn}
                    className="h-8 text-[11px] gap-1"
                  >
                    <RefreshCw className={cn('w-3 h-3', isSigningIn && 'animate-spin')} />
                    تبديل الحساب
                  </Button>
                </div>
              </div>

              {pickerStatusNote && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{pickerStatusNote}</span>
                </div>
              )}

              {/* Search & Breadcrumbs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                <div className="flex items-center gap-1 flex-wrap text-xs">
                  {breadcrumbs.map((crumb, idx) => (
                    <React.Fragment key={`${crumb.id}_${idx}`}>
                      {idx > 0 && <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />}
                      <button
                        type="button"
                        onClick={() => handleClickBreadcrumb(idx)}
                        className={cn(
                          'px-2 py-1 rounded-lg font-bold transition-colors',
                          idx === breadcrumbs.length - 1
                            ? 'bg-blue-100 text-blue-900'
                            : 'text-slate-600 hover:bg-slate-200/70'
                        )}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  ))}
                  {activeSearch && (
                    <span className="text-[11px] bg-amber-100 text-amber-900 px-2 py-0.5 rounded font-bold mr-1">
                      نتائج البحث: "{activeSearch}"
                    </span>
                  )}
                </div>

                <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5 w-full sm:w-72">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث باسم الملف أو الفصل..."
                      className="h-8 pr-8 text-xs bg-white"
                    />
                  </div>
                  <Button type="submit" size="sm" className="h-8 px-3 text-xs bg-slate-900 text-white">
                    بحث
                  </Button>
                </form>
              </div>

              {loadError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{loadError}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      clearWorkspaceTokenOnly();
                      setNeedsAuth(true);
                    }}
                    className="h-7 px-2.5 text-[11px] border-rose-300 text-rose-900 bg-white"
                  >
                    إعادة ربط الحساب
                  </Button>
                </div>
              )}

              {downloadProgress && (
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-indigo-900">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      جاري تنزيل: {downloadProgress.fileName}
                    </span>
                    <span className="font-mono">
                      {downloadProgress.current} / {downloadProgress.total}
                    </span>
                  </div>
                  <div className="h-2 bg-indigo-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{
                        width: `${Math.round(
                          (downloadProgress.current / Math.max(1, downloadProgress.total)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* File & Folder Grid */}
              {isLoadingFiles ? (
                <div className="py-14 flex flex-col items-center justify-center text-slate-500 gap-2 text-xs">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
                  <span>جاري جلب المجلدات وملفات PDF من Google Drive...</span>
                </div>
              ) : visibleFolders.length === 0 && visiblePdfs.length === 0 ? (
                <div className="py-10 px-4 text-center border border-dashed border-blue-200 rounded-2xl bg-blue-50/40 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto">
                    <FolderOpen className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <h4 className="text-sm font-black text-slate-900 font-cairo">
                      {activeSearch
                        ? 'لا توجد ملفات مطابقة لهذا البحث'
                        : 'اختر ملفات PDF عبر منتقي Google Drive الرسمي'}
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      بسبب اعتماد صلاحية <code className="font-mono">drive.file</code> الآمنة، تظهر هنا الملفات التي سبق اختيارها فقط. اضغط الزر أدناه لتصفح جميع مجلداتك في Google Drive واختيار ملفات المنهج:
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => handleOpenGooglePicker()}
                    disabled={isOpeningPicker}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs gap-2 h-10 px-5"
                  >
                    {isOpeningPicker ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    اختيار ملفات PDF عبر منتقي Google Drive
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Folders */}
                  {visibleFolders.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-500">
                        المجلدات ({visibleFolders.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {visibleFolders.map((folder) => (
                          <button
                            key={folder.id}
                            type="button"
                            onClick={() => handleOpenFolder(folder)}
                            className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 transition-all text-right group"
                          >
                            <Folder className="w-5 h-5 text-amber-500 fill-amber-100 shrink-0" />
                            <span className="text-xs font-bold text-slate-800 truncate flex-1 group-hover:text-blue-900">
                              {folder.name}
                            </span>
                            <ChevronLeft className="w-4 h-4 text-slate-300 group-hover:text-blue-500 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* PDFs */}
                  {visiblePdfs.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-500">
                          ملفات PDF ({visiblePdfs.length})
                        </span>
                        {mode === 'multiple' && visiblePdfs.length > 1 && (
                          <button
                            type="button"
                            onClick={handleSelectAllPdfsInView}
                            className="text-[11px] font-bold text-indigo-700 hover:underline"
                          >
                            {visiblePdfs.every((p) => Boolean(selectedMap[p.id]))
                              ? 'إلغاء تحديد الكل'
                              : 'تحديد جميع ملفات PDF في هذا المجلد'}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {visiblePdfs.map((pdf) => {
                          const isSelected = Boolean(selectedMap[pdf.id]);
                          return (
                            <button
                              key={pdf.id}
                              type="button"
                              onClick={() => handleTogglePdfItem(pdf)}
                              className={cn(
                                'flex items-center gap-3 p-3 rounded-xl border text-right transition-all',
                                isSelected
                                  ? 'border-indigo-500 bg-indigo-50/80 shadow-2xs'
                                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                              )}
                            >
                              <div
                                className={cn(
                                  'w-5 h-5 rounded-md border flex items-center justify-center shrink-0',
                                  isSelected
                                    ? 'bg-indigo-600 border-indigo-600 text-white'
                                    : 'border-slate-300 bg-white'
                                )}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5" />}
                              </div>
                              <FileText className="w-5 h-5 text-rose-600 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {pdf.name}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono flex items-center gap-2 mt-0.5">
                                  {pdf.size && <span>{formatFileSize(pdf.size)}</span>}
                                  {pdf.modifiedTime && (
                                    <span>
                                      {new Date(pdf.modifiedTime).toLocaleDateString('ar-IQ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {nextPageToken && (
                    <div className="flex justify-center pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          fetchFolderContents(currentFolderId, activeSearch, nextPageToken, true)
                        }
                        disabled={isLoadingFiles}
                        className="text-xs"
                      >
                        عرض المزيد من الملفات
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-600">
            {selectedList.length > 0
              ? `تم تحديد ${selectedList.length} ملف PDF للاستيراد`
              : mode === 'single'
              ? 'اختر ملف PDF واحداً من القائمة'
              : 'يمكنك تحديد ملف أو عدة ملفات PDF (مثل فصول الكتاب الستة)'}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isDownloading}
              className="text-xs"
            >
              إلغاء
            </Button>
            <Button
              type="button"
              onClick={handleConfirmImport}
              disabled={needsAuth || selectedList.length === 0 || isDownloading}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs gap-2"
            >
              {isDownloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudDownload className="w-4 h-4" />
              )}
              <span>
                استيراد {selectedList.length > 0 ? `(${selectedList.length})` : ''} إلى المنصة
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
