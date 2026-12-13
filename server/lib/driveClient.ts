import { Request, Response } from 'express';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const SAFE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;
export const SAFE_PAGE_TOKEN_RE = /^[a-zA-Z0-9_~+/=-]{1,512}$/;
export const MAX_PDF_DOWNLOAD_BYTES = 50 * 1024 * 1024; // 50 MB limit for PDFs

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
  iconLink?: string;
}

export class DriveApiClientError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 502, code = 'DRIVE_API_ERROR') {
    super(message);
    this.name = 'DriveApiClientError';
    this.status = status;
    this.code = code;
  }
}

export function extractGoogleAccessToken(req: Request): string | null {
  const headerVal = req.headers['x-google-access-token'];
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096 || /[\r\n\s]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function hasPdfMagicHeader(bytes: Buffer): boolean {
  if (!bytes || bytes.length < 5) return false;
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export function mapDriveApiError(
  status: number,
  payload: any,
  fallbackMessage: string
): { httpStatus: number; error: string; code: string } {
  const msg = String(payload?.error?.message || fallbackMessage || 'Google Drive API error');
  const reason = String(
    payload?.error?.errors?.[0]?.reason || payload?.error?.status || ''
  );
  if (status === 401) {
    return {
      httpStatus: 401,
      error: 'انتهت صلاحية رمز الوصول إلى Google Drive. يرجى إعادة تسجيل الدخول بحساب Google.',
      code: 'GOOGLE_TOKEN_EXPIRED',
    };
  }
  if (
    status === 403 &&
    (reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' ||
      reason === 'insufficientPermissions' ||
      msg.toLowerCase().includes('insufficient authentication scopes') ||
      msg.toLowerCase().includes('insufficient permissions'))
  ) {
    return {
      httpStatus: 403,
      error:
        'الرمز الحالي لا يملك صلاحية قراءة Google Drive. يرجى إعادة ربط حساب Google والموافقة على إذن Google Drive.',
      code: 'GOOGLE_SCOPE_INSUFFICIENT',
    };
  }
  if (
    status === 403 &&
    (reason === 'accessNotConfigured' ||
      msg.includes('Google Drive API has not been used') ||
      msg.includes('disabled'))
  ) {
    return {
      httpStatus: 403,
      error: 'خدمة Google Drive API غير مفعّلة في مشروع Google Cloud Console. يرجى تفعيلها ثم إعادة المحاولة.',
      code: 'DRIVE_API_DISABLED',
    };
  }
  return {
    httpStatus: status >= 400 && status < 600 ? status : 502,
    error: msg,
    code: String(payload?.error?.status || 'DRIVE_API_ERROR'),
  };
}

export function sendDriveApiError(
  res: Response,
  status: number,
  payload: any,
  fallbackMessage: string
) {
  const mapped = mapDriveApiError(status, payload, fallbackMessage);
  return res.status(mapped.httpStatus).json({
    error: mapped.error,
    code: mapped.code,
  });
}

export async function fetchDriveFileMeta(
  fileId: string,
  googleToken: string
): Promise<DriveFileMeta> {
  if (!SAFE_DRIVE_ID_RE.test(fileId)) {
    throw new DriveApiClientError('معرف ملف Google Drive غير صالح.', 400, 'INVALID_DRIVE_FILE_ID');
  }

  const params = new URLSearchParams({
    fields: 'id, name, mimeType, size, modifiedTime, parents, webViewLink',
    supportsAllDrives: 'true',
  });

  const response = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${googleToken}` },
      signal: AbortSignal.timeout(20000),
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const mapped = mapDriveApiError(
      response.status,
      data,
      'تعذر قراءة بيانات الملف من Google Drive.'
    );
    throw new DriveApiClientError(mapped.error, mapped.httpStatus, mapped.code);
  }

  return data as DriveFileMeta;
}

export async function downloadDrivePdfBuffer(
  fileId: string,
  googleToken: string
): Promise<{ meta: DriveFileMeta; buffer: Buffer }> {
  const meta = await fetchDriveFileMeta(fileId, googleToken);

  if (meta.mimeType !== 'application/pdf') {
    throw new DriveApiClientError(
      `الملف المحدد (${meta.name || fileId}) ليس بصيغة PDF (${meta.mimeType || 'unknown'}).`,
      400,
      'UNSUPPORTED_MIME_TYPE'
    );
  }

  const declaredSize = Number(meta.size || 0);
  if (declaredSize > MAX_PDF_DOWNLOAD_BYTES) {
    throw new DriveApiClientError(
      `حجم الملف (${Math.round(declaredSize / (1024 * 1024))} MB) يتجاوز الحد الأقصى المسموح به (50 MB).`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const mediaParams = new URLSearchParams({
    alt: 'media',
    supportsAllDrives: 'true',
  });

  const mediaRes = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${mediaParams.toString()}`,
    {
      headers: { Authorization: `Bearer ${googleToken}` },
      signal: AbortSignal.timeout(45000),
    }
  );

  if (!mediaRes.ok) {
    const errJson = await mediaRes.json().catch(() => ({}));
    const mapped = mapDriveApiError(
      mediaRes.status,
      errJson,
      'فشل تنزيل محتوى الملف من Google Drive.'
    );
    throw new DriveApiClientError(mapped.error, mapped.httpStatus, mapped.code);
  }

  const arrayBuf = await mediaRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);

  if (buffer.length > MAX_PDF_DOWNLOAD_BYTES) {
    throw new DriveApiClientError(
      'حجم الملف المستلم يتجاوز الحد الأقصى المسموح به (50 MB).',
      413,
      'FILE_TOO_LARGE'
    );
  }

  if (!hasPdfMagicHeader(buffer)) {
    throw new DriveApiClientError(
      `المحتوى المُنزّل للملف (${meta.name || fileId}) لا يطابق ترويسة PDF القياسية.`,
      400,
      'INVALID_PDF_CONTENT'
    );
  }

  return { meta, buffer };
}

export interface DriveAuthVerificationResult {
  valid: boolean;
  hasDriveReadScope: boolean;
  canReadCurriculumPdfs: boolean;
  expiresInSeconds: number | null;
  expiringSoon: boolean;
  scopes: string[];
  email?: string;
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

const DRIVE_READ_ALLOWED_SCOPES = new Set([
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
]);

/**
 * Authoritatively verifies a Google OAuth2 access token's validity, expiration,
 * Drive read scopes, and live capability to read curriculum PDF files from Google Drive.
 */
export async function verifyGoogleDriveAuthorization(
  googleToken: string | null | undefined,
  options?: { sampleFileId?: string }
): Promise<{ httpStatus: number; result: DriveAuthVerificationResult }> {
  if (!googleToken || typeof googleToken !== 'string' || !googleToken.trim()) {
    return {
      httpStatus: 401,
      result: {
        valid: false,
        hasDriveReadScope: false,
        canReadCurriculumPdfs: false,
        expiresInSeconds: 0,
        expiringSoon: true,
        scopes: [],
        code: 'GOOGLE_AUTH_REQUIRED',
        requiresReauth: true,
        message: 'لم يتم إرفاق رمز تفويض Google Drive. يرجى ربط حساب Google أولاً.',
      },
    };
  }

  const trimmedToken = googleToken.trim();
  let expiresInSeconds: number | null = null;
  let scopes: string[] = [];
  let email: string | undefined;

  // 1. Validate OAuth2 token status, expiration, and granted scopes via POST tokeninfo
  try {
    const tokenInfoRes = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ access_token: trimmedToken }).toString(),
      signal: AbortSignal.timeout(10000),
    });

    const tokenInfoData: any = await tokenInfoRes.json().catch(() => ({}));
    if (tokenInfoRes.status === 400 || tokenInfoRes.status === 401) {
      return {
        httpStatus: 401,
        result: {
          valid: false,
          hasDriveReadScope: false,
          canReadCurriculumPdfs: false,
          expiresInSeconds: 0,
          expiringSoon: true,
          scopes: [],
          code: 'GOOGLE_TOKEN_EXPIRED',
          requiresReauth: true,
          message:
            'انتهت صلاحية رمز الوصول إلى Google Drive (OAuth2 Token). يرجى إعادة تفويض الحساب للمتابعة.',
        },
      };
    }

    if (tokenInfoRes.ok) {
      const rawExp = Number(tokenInfoData?.expires_in);
      expiresInSeconds = Number.isFinite(rawExp) ? Math.max(0, rawExp) : null;
      scopes = String(tokenInfoData?.scope || '')
        .split(/\s+/)
        .filter(Boolean);
      if (typeof tokenInfoData?.email === 'string' && tokenInfoData.email) {
        email = tokenInfoData.email;
      }

      if (expiresInSeconds !== null && expiresInSeconds <= 0) {
        return {
          httpStatus: 401,
          result: {
            valid: false,
            hasDriveReadScope: false,
            canReadCurriculumPdfs: false,
            expiresInSeconds: 0,
            expiringSoon: true,
            scopes,
            email,
            code: 'GOOGLE_TOKEN_EXPIRED',
            requiresReauth: true,
            message: 'انتهت صلاحية رمز Google Drive الحالي. يرجى تجديد التفويض.',
          },
        };
      }

      const hasDriveScope = scopes.some((s) => DRIVE_READ_ALLOWED_SCOPES.has(s));
      if (scopes.length > 0 && !hasDriveScope) {
        return {
          httpStatus: 403,
          result: {
            valid: false,
            hasDriveReadScope: false,
            canReadCurriculumPdfs: false,
            expiresInSeconds,
            expiringSoon: expiresInSeconds !== null && expiresInSeconds <= 120,
            scopes,
            email,
            code: 'GOOGLE_SCOPE_INSUFFICIENT',
            requiresReauth: true,
            message:
              'الحساب متصل لكنه يفتقر إلى صلاحية قراءة Google Drive (drive.file). يرجى إعادة الموافقة على إذن Google Drive واختيار الملفات عبر منتقي Google.',
          },
        };
      }
    }
  } catch {
    // Continue to live Drive probe if tokeninfo endpoint had a transient network issue
  }

  // 2. Live Drive v3 probe confirming API access & PDF read permissions
  try {
    if (options?.sampleFileId) {
      const meta = await fetchDriveFileMeta(options.sampleFileId, trimmedToken);
      const expiringSoon = expiresInSeconds !== null && expiresInSeconds <= 120;
      return {
        httpStatus: 200,
        result: {
          valid: true,
          hasDriveReadScope: true,
          canReadCurriculumPdfs: meta.mimeType === 'application/pdf',
          expiresInSeconds,
          expiringSoon,
          scopes,
          email,
          code: 'OK',
          requiresReauth: false,
          message: 'تم التحقق من تفويض Google Drive وصلاحية قراءة ملفات PDF المنهجية بنجاح.',
          pdfCountSampled: meta.mimeType === 'application/pdf' ? 1 : 0,
        },
      };
    }

    const probeParams = new URLSearchParams({
      q: "trashed = false and mimeType = 'application/pdf'",
      pageSize: '1',
      fields: 'files(id, name, mimeType)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const probeRes = await fetch(`${DRIVE_API_BASE}/files?${probeParams.toString()}`, {
      headers: { Authorization: `Bearer ${trimmedToken}` },
      signal: AbortSignal.timeout(12000),
    });

    const probeData: any = await probeRes.json().catch(() => ({}));
    if (!probeRes.ok) {
      const mapped = mapDriveApiError(
        probeRes.status,
        probeData,
        'تعذر التحقق من صلاحية قراءة ملفات PDF في Google Drive.'
      );
      const code =
        mapped.code === 'GOOGLE_TOKEN_EXPIRED'
          ? 'GOOGLE_TOKEN_EXPIRED'
          : mapped.code === 'GOOGLE_SCOPE_INSUFFICIENT'
          ? 'GOOGLE_SCOPE_INSUFFICIENT'
          : mapped.code === 'DRIVE_API_DISABLED'
          ? 'DRIVE_API_DISABLED'
          : 'DRIVE_API_ERROR';

      return {
        httpStatus: mapped.httpStatus,
        result: {
          valid: false,
          hasDriveReadScope: code !== 'GOOGLE_SCOPE_INSUFFICIENT' && code !== 'GOOGLE_TOKEN_EXPIRED',
          canReadCurriculumPdfs: false,
          expiresInSeconds: code === 'GOOGLE_TOKEN_EXPIRED' ? 0 : expiresInSeconds,
          expiringSoon: code === 'GOOGLE_TOKEN_EXPIRED',
          scopes,
          email,
          code,
          requiresReauth:
            code === 'GOOGLE_TOKEN_EXPIRED' || code === 'GOOGLE_SCOPE_INSUFFICIENT',
          message: mapped.error,
        },
      };
    }

    const sampledCount = Array.isArray(probeData?.files) ? probeData.files.length : 0;
    const expiringSoon = expiresInSeconds !== null && expiresInSeconds <= 120;

    return {
      httpStatus: 200,
      result: {
        valid: true,
        hasDriveReadScope: true,
        canReadCurriculumPdfs: true,
        expiresInSeconds,
        expiringSoon,
        scopes,
        email,
        code: 'OK',
        requiresReauth: false,
        message: expiringSoon
          ? 'صلاحية Google Drive فعّالة لكنها قاربت على الانتهاء؛ يُنصح بتجديد التفويض قريباً.'
          : 'تم التحقق من صلاحيات Google Drive وتفويض OAuth2 لقراءة ملفات PDF المنهجية بنجاح.',
        pdfCountSampled: sampledCount,
      },
    };
  } catch (err: any) {
    if (err instanceof DriveApiClientError) {
      const code =
        err.code === 'GOOGLE_TOKEN_EXPIRED'
          ? 'GOOGLE_TOKEN_EXPIRED'
          : err.code === 'GOOGLE_SCOPE_INSUFFICIENT'
          ? 'GOOGLE_SCOPE_INSUFFICIENT'
          : err.code === 'DRIVE_API_DISABLED'
          ? 'DRIVE_API_DISABLED'
          : 'DRIVE_API_ERROR';
      return {
        httpStatus: err.status,
        result: {
          valid: false,
          hasDriveReadScope: false,
          canReadCurriculumPdfs: false,
          expiresInSeconds: err.status === 401 ? 0 : expiresInSeconds,
          expiringSoon: true,
          scopes,
          email,
          code,
          requiresReauth: err.status === 401 || code === 'GOOGLE_SCOPE_INSUFFICIENT',
          message: err.message,
        },
      };
    }
    return {
      httpStatus: 502,
      result: {
        valid: false,
        hasDriveReadScope: false,
        canReadCurriculumPdfs: false,
        expiresInSeconds,
        expiringSoon: false,
        scopes,
        email,
        code: 'DRIVE_API_ERROR',
        requiresReauth: false,
        message: err?.message || 'تعذر التحقق من الاتصال بخدمة Google Drive.',
      },
    };
  }
}
