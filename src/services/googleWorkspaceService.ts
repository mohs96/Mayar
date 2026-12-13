import {
  reauthenticateWithPopup,
  signInWithPopup,
  linkWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
} from 'firebase/auth';
import {
  auth,
  googleOAuthClientId,
  validateFirebaseGoogleOAuthConfig,
} from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import {
  ensureGoogleIdentityLoaded,
  initializeGapiForDrive,
  syncGapiAccessToken,
} from './googleGapiService';

// Least-privilege non-sensitive Drive scope paired with Google Picker API
export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

export type WorkspaceScopeMode = 'drive' | 'workspace';

let isSigningIn = false;
// Strictly in-memory token cache (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt: number | null = null;
let cachedGoogleUser: {
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
} | null = null;

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
  iconLink?: string;
}

export interface ListDriveFilesResult {
  files: DriveFileItem[];
  nextPageToken: string | null;
}

export interface DriveAccessStatus {
  authorized: boolean;
  hasDriveReadScope: boolean;
  canReadCurriculumPdfs: boolean;
  expiresInSeconds: number | null;
  expiringSoon: boolean;
  email?: string | null;
  code:
    | 'OK'
    | 'GOOGLE_AUTH_REQUIRED'
    | 'GOOGLE_TOKEN_EXPIRED'
    | 'GOOGLE_SCOPE_INSUFFICIENT'
    | 'DRIVE_API_DISABLED'
    | 'DRIVE_API_ERROR';
  requiresReauth: boolean;
  message: string;
  pdfCountSampled?: number;
}

export function isDriveFolder(item: Pick<DriveFileItem, 'mimeType'>): boolean {
  return item.mimeType === 'application/vnd.google-apps.folder';
}

export function isDrivePdf(item: Pick<DriveFileItem, 'mimeType' | 'name'>): boolean {
  return (
    item.mimeType === 'application/pdf' ||
    item.name.toLowerCase().endsWith('.pdf')
  );
}

export function getRemainingTokenSeconds(): number | null {
  if (!cachedAccessToken || !cachedTokenExpiresAt) return null;
  return Math.max(0, Math.floor((cachedTokenExpiresAt - Date.now()) / 1000));
}

function isLocalTokenExpired(minRemainingSeconds = 15): boolean {
  if (!cachedAccessToken) return true;
  if (!cachedTokenExpiresAt) return false;
  return cachedTokenExpiresAt - Date.now() <= minRemainingSeconds * 1000;
}

function createGoogleWorkspaceProvider(
  scopes: readonly string[],
  options?: { forceAccountSelect?: boolean; forceConsent?: boolean; loginHint?: string }
): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of scopes) {
    p.addScope(scope);
  }
  const promptParts: string[] = [];
  if (options?.forceAccountSelect !== false) {
    promptParts.push('select_account');
  }
  if (options?.forceConsent) {
    promptParts.push('consent');
  }

  const customParams: Record<string, string> = {
    include_granted_scopes: 'false',
  };
  if (promptParts.length > 0) {
    customParams.prompt = promptParts.join(' ');
  }
  if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  p.setCustomParameters(customParams);
  return p;
}

async function requestGisAccessToken(
  scopes: readonly string[],
  options?: { loginHint?: string; prompt?: string }
): Promise<string> {
  const configValidation = validateFirebaseGoogleOAuthConfig();
  if (!configValidation.valid || !googleOAuthClientId) {
    throw new Error(
      configValidation.issues[0] ||
        'معرّف العميل OAuth Client ID غير مضبوط بشكل صحيح في firebase-applet-config.json.'
    );
  }

  await ensureGoogleIdentityLoaded();
  const oauth2 = (window as any).google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('تعذر تهيئة خدمة تفويض Google Identity Services في المتصفح.');
  }

  return new Promise<string>((resolve, reject) => {
    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: googleOAuthClientId,
        scope: scopes.join(' '),
        include_granted_scopes: false,
        hint: options?.loginHint,
        prompt: options?.prompt ?? 'select_account',
        callback: (resp: any) => {
          if (resp?.error) {
            const err: any = new Error(resp.error_description || resp.error);
            err.code =
              resp.error === 'popup_closed_by_user' || resp.error === 'access_denied'
                ? 'auth/popup-closed-by-user'
                : String(resp.error);
            reject(err);
            return;
          }
          if (!resp?.access_token) {
            reject(new Error('لم يتم استلام رمز الوصول (Access Token) من Google.'));
            return;
          }
          resolve(resp.access_token);
        },
        error_callback: (errObj: any) => {
          const type = String(errObj?.type || '');
          const err: any = new Error(errObj?.message || 'تم إغلاق نافذة التفويض.');
          err.code =
            type === 'popup_closed'
              ? 'auth/popup-closed-by-user'
              : type === 'popup_failed_to_open'
              ? 'auth/popup-blocked'
              : 'GIS_OAUTH_ERROR';
          reject(err);
        },
      });
      tokenClient.requestAccessToken();
    } catch (e) {
      reject(e);
    }
  });
}

async function verifyGoogleTokenAndProfile(
  accessToken: string,
  requireDriveScope = true
): Promise<{
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  scopes: string[];
  expiresInSeconds: number | null;
}> {
  let scopes: string[] = [];
  let expiresInSeconds: number | null = null;

  try {
    const tokenInfoRes = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ access_token: accessToken }).toString(),
    });
    if (tokenInfoRes.status === 400 || tokenInfoRes.status === 401) {
      const err: any = new Error(
        'انتهت صلاحية رمز الوصول إلى Google (OAuth2 Token) أو أنه غير صالح.'
      );
      err.code = 'GOOGLE_TOKEN_EXPIRED';
      err.requiresReauth = true;
      throw err;
    }
    if (tokenInfoRes.ok) {
      const tokenInfo = await tokenInfoRes.json().catch(() => ({}));
      const rawExp = Number(tokenInfo?.expires_in);
      if (Number.isFinite(rawExp)) {
        expiresInSeconds = Math.max(0, rawExp);
        if (expiresInSeconds <= 0) {
          const err: any = new Error(
            'انتهت صلاحية رمز الوصول إلى Google Drive. يرجى إعادة تفويض الحساب.'
          );
          err.code = 'GOOGLE_TOKEN_EXPIRED';
          err.requiresReauth = true;
          throw err;
        }
      }
      scopes = String(tokenInfo?.scope || '')
        .split(/\s+/)
        .filter(Boolean);
      if (requireDriveScope) {
        const hasDriveScope =
          scopes.includes('https://www.googleapis.com/auth/drive.file') ||
          scopes.includes('https://www.googleapis.com/auth/drive.readonly') ||
          scopes.includes('https://www.googleapis.com/auth/drive');
        if (scopes.length > 0 && !hasDriveScope) {
          const err: any = new Error(
            'لم يتم منح صلاحية Google Drive (drive.file). يرجى الموافقة على إذن Google Drive داخل نافذة تسجيل الدخول.'
          );
          err.code = 'GOOGLE_SCOPE_INSUFFICIENT';
          err.requiresReauth = true;
          throw err;
        }
      }
    }
  } catch (err: any) {
    if (err?.code === 'GOOGLE_TOKEN_EXPIRED' || err?.code === 'GOOGLE_SCOPE_INSUFFICIENT') {
      throw err;
    }
  }

  let profile: { email?: string | null; displayName?: string | null; photoURL?: string | null } = {};
  try {
    const userRes = await fetch('https://www.googleapis.com/oauth2/v1/userinfo?alt=json', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userRes.ok) {
      const ct = userRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const info = await userRes.json();
        profile = {
          email: info.email || null,
          displayName: info.name || null,
          photoURL: info.picture || null,
        };
      }
    }
  } catch {
    // Non-fatal; Drive scope is already verified
  }

  return { ...profile, scopes, expiresInSeconds };
}

export const initGoogleWorkspaceAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  if (cachedAccessToken) {
    if (isLocalTokenExpired(10)) {
      clearWorkspaceTokenOnly();
      if (onAuthFailure) onAuthFailure();
    } else {
      verifyGoogleTokenAndProfile(cachedAccessToken, false)
        .then((info) => {
          if (info.expiresInSeconds !== null) {
            cachedTokenExpiresAt = Date.now() + info.expiresInSeconds * 1000;
          }
          if (info.email || info.displayName) {
            cachedGoogleUser = {
              email: info.email,
              displayName: info.displayName,
              photoURL: info.photoURL,
            };
          }
          if (onAuthSuccess && cachedAccessToken) {
            onAuthSuccess((cachedGoogleUser || {}) as any, cachedAccessToken);
          }
        })
        .catch(() => {
          clearWorkspaceTokenOnly();
          if (onAuthFailure) onAuthFailure();
        });
    }
  }

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken && !isLocalTokenExpired(10)) {
        if (onAuthSuccess) onAuthSuccess((cachedGoogleUser || user) as any, cachedAccessToken);
      } else if (!isSigningIn) {
        if (cachedAccessToken && isLocalTokenExpired(10)) {
          clearWorkspaceTokenOnly();
        }
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      clearWorkspaceTokenOnly();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const signInWithGoogleWorkspace = async (options?: {
  scopeMode?: WorkspaceScopeMode;
  forceAccountSelect?: boolean;
  switchAccount?: boolean;
  forceConsent?: boolean;
}): Promise<{
  user: { email?: string | null; displayName?: string | null; photoURL?: string | null };
  accessToken: string;
  expiresInSeconds: number | null;
} | null> => {
  const scopeMode: WorkspaceScopeMode = options?.scopeMode || 'drive';
  const scopes =
    scopeMode === 'workspace' ? GOOGLE_WORKSPACE_SCOPES : GOOGLE_DRIVE_SCOPES;

  try {
    isSigningIn = true;
    let accessToken: string | undefined;
    let firebaseUserFallback: User | null = auth.currentUser;

    const currentUser = auth.currentUser;
    const hasGoogleLinked = Boolean(
      currentUser?.providerData?.some((p) => p.providerId === 'google.com')
    );

    // 1. If switching to a separate Google Drive account without logging out of Firebase Admin session,
    //    prefer Google Identity Services token client.
    if (options?.switchAccount) {
      accessToken = await requestGisAccessToken(scopes, {
        prompt: 'select_account',
      });
    } else {
      const provider = createGoogleWorkspaceProvider(scopes, {
        forceAccountSelect: options?.forceAccountSelect ?? false,
        forceConsent: options?.forceConsent ?? false,
        loginHint: cachedGoogleUser?.email || currentUser?.email || undefined,
      });

      try {
        if (currentUser && hasGoogleLinked) {
          // Reuses primary Firebase Auth instance & keeps current admin/user session untouched
          const result = await reauthenticateWithPopup(currentUser, provider);
          accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
          firebaseUserFallback = result.user;
        } else if (currentUser && !hasGoogleLinked) {
          const result = await linkWithPopup(currentUser, provider);
          accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
          firebaseUserFallback = result.user;
        } else {
          const result = await signInWithPopup(auth, provider);
          accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
          firebaseUserFallback = result.user;
        }
      } catch (popupErr: any) {
        const errCode = String(popupErr?.code || '');
        if (
          errCode === 'auth/user-mismatch' ||
          errCode === 'auth/credential-already-in-use' ||
          errCode === 'auth/provider-already-linked'
        ) {
          // User selected a different Google account in popup: obtain OAuth token via GIS without replacing Firebase session
          accessToken = await requestGisAccessToken(scopes, {
            prompt: 'select_account',
          });
        } else {
          throw popupErr;
        }
      }
    }

    if (!accessToken) {
      throw new Error('تعذر الحصول على رمز الوصول (Access Token) من Google Auth.');
    }

    const verified = await verifyGoogleTokenAndProfile(accessToken, true);

    const ttlSeconds = verified.expiresInSeconds ?? 3500;
    const userSummary = {
      email: verified.email || firebaseUserFallback?.email || null,
      displayName: verified.displayName || firebaseUserFallback?.displayName || null,
      photoURL: verified.photoURL || firebaseUserFallback?.photoURL || null,
    };

    cachedAccessToken = accessToken;
    cachedTokenExpiresAt = Date.now() + ttlSeconds * 1000;
    cachedGoogleUser = userSummary;
    syncGapiAccessToken(cachedAccessToken);
    void initializeGapiForDrive()
      .then(() => {
        if (cachedAccessToken) syncGapiAccessToken(cachedAccessToken);
      })
      .catch(() => {});
    return {
      user: userSummary,
      accessToken: cachedAccessToken,
      expiresInSeconds: verified.expiresInSeconds,
    };
  } catch (error: any) {
    if (
      error?.code === 'auth/unauthorized-domain' ||
      error?.message?.includes('auth/unauthorized-domain')
    ) {
      console.warn('Firebase Auth: Current domain is not in Authorized Domains list in Firebase Console.');
    } else {
      console.warn('Google Workspace sign-in warning:', error?.code || error?.message || error);
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const verifyAndSetManualWorkspaceToken = async (
  rawToken: string,
  requireDriveScope = true
): Promise<{
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
}> => {
  const trimmed = rawToken.trim();
  if (!trimmed || /[\r\n\s]/.test(trimmed)) {
    throw new Error('صيغة Access Token غير صالحة.');
  }
  const verified = await verifyGoogleTokenAndProfile(trimmed, requireDriveScope);
  const ttlSeconds = verified.expiresInSeconds ?? 3500;
  cachedAccessToken = trimmed;
  cachedTokenExpiresAt = Date.now() + ttlSeconds * 1000;
  cachedGoogleUser = {
    email: verified.email || null,
    displayName: verified.displayName || null,
    photoURL: verified.photoURL || null,
  };
  syncGapiAccessToken(cachedAccessToken);
  void initializeGapiForDrive()
    .then(() => {
      if (cachedAccessToken) syncGapiAccessToken(cachedAccessToken);
    })
    .catch(() => {});
  return cachedGoogleUser;
};

export const setManualWorkspaceAccessToken = (token: string | null) => {
  cachedAccessToken = token ? token.trim() : null;
  cachedTokenExpiresAt = cachedAccessToken ? Date.now() + 3500 * 1000 : null;
  if (!cachedAccessToken) {
    cachedGoogleUser = null;
  }
  syncGapiAccessToken(cachedAccessToken);
};

export const getWorkspaceAccessToken = async (): Promise<string | null> => {
  if (!cachedAccessToken || isLocalTokenExpired(10)) {
    if (cachedAccessToken && isLocalTokenExpired(10)) {
      clearWorkspaceTokenOnly();
    }
    return null;
  }
  syncGapiAccessToken(cachedAccessToken);
  return cachedAccessToken;
};

export const getCachedWorkspaceUser = () => cachedGoogleUser;

export const clearWorkspaceTokenOnly = () => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = null;
  cachedGoogleUser = null;
  syncGapiAccessToken(null);
};

export const disconnectGoogleWorkspace = async (alsoSignOutFirebase = false) => {
  clearWorkspaceTokenOnly();
  if (alsoSignOutFirebase) {
    await signOut(auth).catch(() => {});
  }
};

/**
 * Authoritatively verifies Google Drive OAuth2 permissions, token lifetime,
 * and live PDF-reading capability for the Meyar platform.
 * Automatically clears expired/insufficient cached tokens so the UI can re-authorize cleanly.
 */
export async function verifyGoogleDriveAccess(options?: {
  accessToken?: string;
  sampleFileId?: string;
  autoClearOnInvalid?: boolean;
}): Promise<DriveAccessStatus> {
  const usingCached = !options?.accessToken;
  const token = options?.accessToken || cachedAccessToken;
  const shouldClear = options?.autoClearOnInvalid !== false;

  if (!token) {
    return {
      authorized: false,
      hasDriveReadScope: false,
      canReadCurriculumPdfs: false,
      expiresInSeconds: 0,
      expiringSoon: true,
      code: 'GOOGLE_AUTH_REQUIRED',
      requiresReauth: true,
      message: 'لم يتم ربط حساب Google Drive بعد. يرجى تفويض الوصول أولاً.',
    };
  }

  if (usingCached && isLocalTokenExpired(15)) {
    if (shouldClear) clearWorkspaceTokenOnly();
    return {
      authorized: false,
      hasDriveReadScope: false,
      canReadCurriculumPdfs: false,
      expiresInSeconds: 0,
      expiringSoon: true,
      code: 'GOOGLE_TOKEN_EXPIRED',
      requiresReauth: true,
      message:
        'انتهت صلاحية تفويض Google Drive (OAuth2 Token). يرجى إعادة تفويض الحساب للاستمرار في قراءة ملفات PDF.',
    };
  }

  try {
    const baseHeaders = await getAuthHeaders();
    const sp = new URLSearchParams();
    if (options?.sampleFileId) sp.set('sampleFileId', options.sampleFileId);
    const querySuffix = sp.toString() ? `?${sp.toString()}` : '';

    const res = await fetch(`/api/drive/verify-access${querySuffix}`, {
      headers: {
        ...baseHeaders,
        'X-Google-Access-Token': token,
      },
    });

    const data = await parseJsonResponse(res).catch(() => ({}));
    if (res.ok && data?.valid) {
      if (usingCached && typeof data.expiresInSeconds === 'number') {
        cachedTokenExpiresAt = Date.now() + data.expiresInSeconds * 1000;
      }
      if (usingCached && data.email && (!cachedGoogleUser || !cachedGoogleUser.email)) {
        cachedGoogleUser = { ...(cachedGoogleUser || {}), email: data.email };
      }
      return {
        authorized: true,
        hasDriveReadScope: Boolean(data.hasDriveReadScope),
        canReadCurriculumPdfs: Boolean(data.canReadCurriculumPdfs),
        expiresInSeconds:
          typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : null,
        expiringSoon: Boolean(data.expiringSoon),
        email: data.email || cachedGoogleUser?.email || null,
        code: 'OK',
        requiresReauth: false,
        message:
          data.message ||
          'صلاحيات Google Drive وتفويض OAuth2 فعّالة وجاهزة لقراءة ملفات PDF المنهجية.',
        pdfCountSampled: data.pdfCountSampled,
      };
    }

    const code =
      data?.code === 'GOOGLE_TOKEN_EXPIRED' || res.status === 401
        ? 'GOOGLE_TOKEN_EXPIRED'
        : data?.code === 'GOOGLE_SCOPE_INSUFFICIENT'
        ? 'GOOGLE_SCOPE_INSUFFICIENT'
        : data?.code === 'DRIVE_API_DISABLED'
        ? 'DRIVE_API_DISABLED'
        : 'DRIVE_API_ERROR';

    const requiresReauth =
      code === 'GOOGLE_TOKEN_EXPIRED' || code === 'GOOGLE_SCOPE_INSUFFICIENT';

    if (usingCached && shouldClear && requiresReauth) {
      clearWorkspaceTokenOnly();
    }

    return {
      authorized: false,
      hasDriveReadScope: code !== 'GOOGLE_SCOPE_INSUFFICIENT' && code !== 'GOOGLE_TOKEN_EXPIRED',
      canReadCurriculumPdfs: false,
      expiresInSeconds: code === 'GOOGLE_TOKEN_EXPIRED' ? 0 : data?.expiresInSeconds ?? null,
      expiringSoon: code === 'GOOGLE_TOKEN_EXPIRED',
      email: data?.email || cachedGoogleUser?.email || null,
      code,
      requiresReauth,
      message:
        data?.message ||
        data?.error ||
        'تعذر التحقق من صلاحيات Google Drive الحالية.',
    };
  } catch (err: any) {
    return {
      authorized: false,
      hasDriveReadScope: false,
      canReadCurriculumPdfs: false,
      expiresInSeconds: getRemainingTokenSeconds(),
      expiringSoon: false,
      code: 'DRIVE_API_ERROR',
      requiresReauth: false,
      message: err?.message || 'حدث خطأ أثناء التحقق من صلاحيات Google Drive.',
    };
  }
}

/**
 * Ensures a valid, non-expired Google Drive OAuth2 access token with Drive read
 * permissions is ready before reading or extracting curriculum PDFs.
 * Supports optional interactive re-authorization when the token is expired.
 */
export async function ensureValidGoogleDriveToken(options?: {
  minRemainingSeconds?: number;
  interactiveRefresh?: boolean;
  sampleFileId?: string;
}): Promise<string> {
  const minRemaining = options?.minRemainingSeconds ?? 60;
  const current = cachedAccessToken;

  if (current && !isLocalTokenExpired(minRemaining)) {
    const remaining = getRemainingTokenSeconds();
    if (remaining === null || remaining > minRemaining) {
      if (!options?.sampleFileId && remaining !== null && remaining > 300) {
        return current;
      }
      const status = await verifyGoogleDriveAccess({
        accessToken: current,
        sampleFileId: options?.sampleFileId,
        autoClearOnInvalid: true,
      });
      if (status.authorized) {
        return current;
      }
      if (!options?.interactiveRefresh) {
        const err: any = new Error(status.message);
        err.code = status.code;
        err.requiresReauth = status.requiresReauth;
        throw err;
      }
    }
  } else if (current && isLocalTokenExpired(minRemaining)) {
    clearWorkspaceTokenOnly();
  }

  if (options?.interactiveRefresh) {
    const refreshed = await signInWithGoogleWorkspace({
      scopeMode: 'drive',
      forceAccountSelect: false,
    });
    if (refreshed?.accessToken) {
      return refreshed.accessToken;
    }
  }

  const err: any = new Error(
    current
      ? 'انتهت صلاحية تفويض Google Drive (OAuth2 Token). يرجى إعادة تفويض الحساب لقراءة ملفات PDF.'
      : 'يرجى ربط وتفويض حساب Google Drive أولاً لقراءة ملفات PDF المنهجية.'
  );
  err.code = current ? 'GOOGLE_TOKEN_EXPIRED' : 'GOOGLE_AUTH_REQUIRED';
  err.requiresReauth = true;
  throw err;
}

async function getDriveRequestHeaders(overrideToken?: string): Promise<Record<string, string>> {
  const googleToken = overrideToken || cachedAccessToken;
  if (!overrideToken) {
    if (!googleToken) {
      const err: any = new Error('يرجى ربط حساب Google أولاً للوصول إلى Google Drive.');
      err.code = 'GOOGLE_AUTH_REQUIRED';
      err.requiresReauth = true;
      throw err;
    }
    if (isLocalTokenExpired(15)) {
      clearWorkspaceTokenOnly();
      const err: any = new Error(
        'انتهت صلاحية تفويض Google Drive (OAuth2 Token). يرجى إعادة تسجيل الدخول بحساب Google.'
      );
      err.code = 'GOOGLE_TOKEN_EXPIRED';
      err.requiresReauth = true;
      throw err;
    }
  }

  const baseHeaders = await getAuthHeaders();
  return {
    ...baseHeaders,
    'X-Google-Access-Token': googleToken!,
  };
}

function shouldResetWorkspaceToken(status: number, code?: string): boolean {
  return (
    (status === 401 && (code === 'GOOGLE_TOKEN_EXPIRED' || code === 'GOOGLE_AUTH_REQUIRED')) ||
    code === 'GOOGLE_SCOPE_INSUFFICIENT'
  );
}

export async function listDriveFiles(params?: {
  folderId?: string;
  searchQuery?: string;
  pageToken?: string;
  includeAllTypes?: boolean;
  accessToken?: string;
}): Promise<ListDriveFilesResult> {
  const headers = await getDriveRequestHeaders(params?.accessToken);
  const sp = new URLSearchParams();
  if (params?.folderId) sp.set('folderId', params.folderId);
  if (params?.searchQuery?.trim()) sp.set('q', params.searchQuery.trim());
  if (params?.pageToken) sp.set('pageToken', params.pageToken);
  if (params?.includeAllTypes) sp.set('includeAllTypes', 'true');

  const res = await fetch(`/api/drive/files?${sp.toString()}`, { headers });
  const data = await parseJsonResponse(res).catch(() => ({}));
  if (!res.ok) {
    const expiredOrInsufficient = shouldResetWorkspaceToken(res.status, data?.code);
    if (expiredOrInsufficient) {
      clearWorkspaceTokenOnly();
    }
    const err: any = new Error(data?.error || 'تعذر قراءة الملفات من Google Drive.');
    err.status = res.status;
    err.code = data?.code;
    err.requiresReauth = expiredOrInsufficient;
    throw err;
  }

  return {
    files: Array.isArray(data.files) ? data.files : [],
    nextPageToken: data.nextPageToken || null,
  };
}

export async function downloadDrivePdfAsFile(
  driveFile: Pick<DriveFileItem, 'id' | 'name'>,
  accessToken?: string
): Promise<File> {
  const headers = await getDriveRequestHeaders(accessToken);
  const res = await fetch(`/api/drive/files/${encodeURIComponent(driveFile.id)}/download`, {
    headers,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const expiredOrInsufficient = shouldResetWorkspaceToken(res.status, data?.code);
    if (expiredOrInsufficient) {
      clearWorkspaceTokenOnly();
    }
    const err: any = new Error(
      data?.error || `فشل تنزيل الملف (${driveFile.name}) من Google Drive.`
    );
    err.status = res.status;
    err.code = data?.code;
    err.requiresReauth = expiredOrInsufficient;
    throw err;
  }

  const blob = await res.blob();
  const normalizedName = driveFile.name.toLowerCase().endsWith('.pdf')
    ? driveFile.name
    : `${driveFile.name}.pdf`;
  return new File([blob], normalizedName, { type: 'application/pdf' });
}

/**
 * Infers Iraqi textbook chapter order (1..12) from a Drive PDF filename when batch-importing chapters.
 */
export function detectChapterOrderFromFilename(fileName: string): number | null {
  const lower = fileName.toLowerCase();

  const arabicOrdinals: Array<[RegExp, number]> = [
    [/الفصل\s*(?:ال)?[أا]ول|الاول/, 1],
    [/الفصل\s*الثاني|الثاني/, 2],
    [/الفصل\s*الثالث|الثالث/, 3],
    [/الفصل\s*الرابع|الرابع/, 4],
    [/الفصل\s*الخامس|الخامس/, 5],
    [/الفصل\s*السادس|السادس/, 6],
    [/الفصل\s*السابع|السابع/, 7],
    [/الفصل\s*الثامن|الثامن/, 8],
  ];
  for (const [pattern, order] of arabicOrdinals) {
    if (pattern.test(fileName)) return order;
  }

  const explicitMatch =
    lower.match(/(?:chapter|ch|فصل|الفصل)[_\s-]*0*([1-9][0-2]?)/i) ||
    lower.match(/(?:^|[\s_-])0*([1-9])(?:[\s_.-]|$)/);
  if (explicitMatch) {
    const num = Number(explicitMatch[1]);
    if (Number.isInteger(num) && num >= 1 && num <= 12) return num;
  }

  return null;
}
