import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import {
  DRIVE_API_BASE,
  DriveApiClientError,
  SAFE_DRIVE_ID_RE,
  SAFE_PAGE_TOKEN_RE,
  downloadDrivePdfBuffer,
  escapeDriveQueryLiteral,
  extractGoogleAccessToken,
  fetchDriveFileMeta,
  sendDriveApiError,
  verifyGoogleDriveAuthorization,
} from '../lib/driveClient';

export const driveRouter = Router();

driveRouter.use(authenticateFirebaseUser);
driveRouter.use(requireRoles(['admin', 'super_admin', 'editor', 'teacher']));

/**
 * GET /api/drive/verify-access
 * Verifies OAuth2 authorization, token lifetime, drive.readonly scope,
 * and live PDF reading capability on Google Drive.
 */
driveRouter.get('/verify-access', async (req: AuthenticatedRequest, res: Response) => {
  const googleToken = extractGoogleAccessToken(req);
  const sampleFileId =
    typeof req.query.sampleFileId === 'string' && req.query.sampleFileId.trim()
      ? req.query.sampleFileId.trim()
      : undefined;

  const { httpStatus, result } = await verifyGoogleDriveAuthorization(googleToken, {
    sampleFileId,
  });
  return res.status(httpStatus).json({
    ...result,
    error: result.valid ? undefined : result.message,
  });
});

driveRouter.post('/verify-access', async (req: AuthenticatedRequest, res: Response) => {
  const googleToken = extractGoogleAccessToken(req);
  const sampleFileId =
    typeof req.body?.sampleFileId === 'string' && req.body.sampleFileId.trim()
      ? req.body.sampleFileId.trim()
      : undefined;

  const { httpStatus, result } = await verifyGoogleDriveAuthorization(googleToken, {
    sampleFileId,
  });
  return res.status(httpStatus).json({
    ...result,
    error: result.valid ? undefined : result.message,
  });
});

/**
 * GET /api/drive/files
 * Lists folders and PDF files (including shortcuts to folders/PDFs) from the authenticated user's Google Drive.
 */
driveRouter.get('/files', async (req: AuthenticatedRequest, res: Response) => {
  const googleToken = extractGoogleAccessToken(req);
  if (!googleToken) {
    return res.status(401).json({
      error: 'يرجى ربط حساب Google أولاً للوصول إلى ملفات Google Drive.',
      code: 'GOOGLE_AUTH_REQUIRED',
    });
  }

  const rawFolderId = typeof req.query.folderId === 'string' ? req.query.folderId.trim() : 'root';
  const rawSearch = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const rawPageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.trim() : '';
  const includeAllTypes = req.query.includeAllTypes === 'true';

  if (
    rawFolderId &&
    rawFolderId !== 'root' &&
    rawFolderId !== 'sharedWithMe' &&
    !SAFE_DRIVE_ID_RE.test(rawFolderId)
  ) {
    return res.status(400).json({ error: 'معرف المجلد غير صالح.' });
  }

  if (rawPageToken && !SAFE_PAGE_TOKEN_RE.test(rawPageToken)) {
    return res.status(400).json({ error: 'رمز الصفحة غير صالح.' });
  }

  const queryParts: string[] = ['trashed = false'];
  if (!includeAllTypes) {
    queryParts.push(
      "(mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.shortcut')"
    );
  }

  if (rawSearch) {
    queryParts.push(`name contains '${escapeDriveQueryLiteral(rawSearch)}'`);
  } else if (rawFolderId === 'sharedWithMe') {
    queryParts.push('sharedWithMe = true');
  } else {
    const parentId = rawFolderId || 'root';
    queryParts.push(`'${parentId}' in parents`);
  }

  const searchParams = new URLSearchParams({
    q: queryParts.join(' and '),
    fields:
      'nextPageToken, files(id, name, mimeType, size, modifiedTime, parents, webViewLink, iconLink, shortcutDetails(targetId, targetMimeType))',
    pageSize: '100',
    orderBy: 'folder,name',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  if (rawPageToken) {
    searchParams.set('pageToken', rawPageToken);
  }

  try {
    const response = await fetch(`${DRIVE_API_BASE}/files?${searchParams.toString()}`, {
      headers: {
        Authorization: `Bearer ${googleToken}`,
      },
      signal: AbortSignal.timeout(20000),
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await response.text();
      return res.status(response.status || 502).json({
        error: text || 'استجابة غير متوقعة من Google Drive API.',
      });
    }

    const data = await response.json();
    if (!response.ok) {
      return sendDriveApiError(res, response.status, data, 'تعذر جلب ملفات Google Drive.');
    }

    const rawFiles: any[] = Array.isArray(data.files) ? data.files : [];
    const normalizedFiles = rawFiles
      .map((item) => {
        if (item?.mimeType === 'application/vnd.google-apps.shortcut') {
          const targetId = item?.shortcutDetails?.targetId;
          const targetMime = item?.shortcutDetails?.targetMimeType;
          if (!targetId || !targetMime) return null;
          if (
            !includeAllTypes &&
            targetMime !== 'application/vnd.google-apps.folder' &&
            targetMime !== 'application/pdf'
          ) {
            return null;
          }
          return {
            ...item,
            id: targetId,
            mimeType: targetMime,
          };
        }
        return item;
      })
      .filter(Boolean);

    return res.json({
      files: normalizedFiles,
      nextPageToken: data.nextPageToken || null,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'فشل الاتصال بخدمة Google Drive.' });
  }
});

/**
 * GET /api/drive/files/:fileId/meta
 * Returns metadata for a single Google Drive file or folder.
 */
driveRouter.get('/files/:fileId/meta', async (req: AuthenticatedRequest, res: Response) => {
  const googleToken = extractGoogleAccessToken(req);
  if (!googleToken) {
    return res.status(401).json({
      error: 'يرجى ربط حساب Google أولاً.',
      code: 'GOOGLE_AUTH_REQUIRED',
    });
  }

  try {
    const meta = await fetchDriveFileMeta(req.params.fileId, googleToken);
    return res.json(meta);
  } catch (err: any) {
    if (err instanceof DriveApiClientError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({ error: err?.message || 'تعذر قراءة بيانات الملف.' });
  }
});

/**
 * GET /api/drive/files/:fileId/download
 * Securely proxies a PDF file download from Google Drive to the admin browser client.
 */
driveRouter.get('/files/:fileId/download', async (req: AuthenticatedRequest, res: Response) => {
  const googleToken = extractGoogleAccessToken(req);
  if (!googleToken) {
    return res.status(401).json({
      error: 'يرجى ربط حساب Google أولاً لتنزيل الملف من Google Drive.',
      code: 'GOOGLE_AUTH_REQUIRED',
    });
  }

  try {
    const { meta, buffer } = await downloadDrivePdfBuffer(req.params.fileId, googleToken);
    const safeFileName = String(meta.name || `drive_${req.params.fileId}.pdf`).replace(
      /["\r\n]/g,
      '_'
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(safeFileName)}`
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buffer);
  } catch (err: any) {
    if (err instanceof DriveApiClientError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    return res
      .status(500)
      .json({ error: err?.message || 'حدث خطأ أثناء تنزيل ملف PDF من Google Drive.' });
  }
});
