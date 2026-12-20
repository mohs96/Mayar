import { Router, Response } from 'express';
import { adminDb } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';
import {
  DriveApiClientError,
  SAFE_DRIVE_ID_RE,
  extractGoogleAccessToken,
} from '../lib/driveClient';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import {
  DriveExtractionSourceType,
  deleteExtractionAndRecords,
  generateExamQuestionsFromMinisterial,
  getDrivePdfExtractionDetail,
  listDrivePdfExtractions,
  listMathEquations,
  processGoogleDrivePdfWithGemini,
  processUploadedPdfWithGemini,
  processUploadedSessionPdfWithGemini,
  setExtractionPublishStatus,
} from '../services/drivePdfGeminiService';

export const drivePdfRouter = Router();

drivePdfRouter.use(authenticateFirebaseUser);

const staffViewerRoles = ['admin', 'super_admin', 'editor', 'supervisor', 'teacher'];
const extractionAdminRoles = ['admin', 'super_admin', 'editor', 'teacher'];

const ALLOWED_SOURCE_TYPES = new Set<DriveExtractionSourceType>([
  'textbook',
  'ministerial',
  'solutions',
  'general_math',
]);

async function isStaffUid(uid: string, email?: string, emailVerified?: boolean): Promise<boolean> {
  if (!adminDb) return false;
  if (isSuperAdminEmail(email, emailVerified)) return true;
  const roleDoc = await adminDb.collection('userRoles').doc(uid).get();
  if (!roleDoc.exists) return false;
  return staffViewerRoles.includes(String(roleDoc.data()?.role || ''));
}

/**
 * POST /api/drive-pdf/process
 * Downloads one or more PDF files from Google Drive directly on the backend,
 * extracts structured math equations & questions via Gemini API, and stores them in Firestore.
 */
drivePdfRouter.post(
  '/process',
  requireRoles(extractionAdminRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    const googleToken = extractGoogleAccessToken(req);
    if (!googleToken) {
      return res.status(401).json({
        error: 'يرجى ربط حساب Google أولاً لتتمكن الخدمة الخلفية من قراءة ملف PDF من Google Drive.',
        code: 'GOOGLE_AUTH_REQUIRED',
      });
    }

    const body = req.body || {};
    const rawIds: string[] = Array.isArray(body.fileIds)
      ? body.fileIds.map((id: any) => String(id || '').trim()).filter(Boolean)
      : typeof body.fileId === 'string' && body.fileId.trim()
      ? [body.fileId.trim()]
      : [];

    if (rawIds.length === 0 || rawIds.length > 6) {
      return res.status(400).json({
        error: 'يجب تحديد ما بين 1 و 6 معرفات ملفات PDF صالحة من Google Drive.',
      });
    }

    for (const fid of rawIds) {
      if (!SAFE_DRIVE_ID_RE.test(fid)) {
        return res.status(400).json({ error: `معرف ملف Google Drive غير صالح: ${fid}` });
      }
    }

    const sourceType: DriveExtractionSourceType = ALLOWED_SOURCE_TYPES.has(body.sourceType)
      ? body.sourceType
      : 'general_math';

    const results: any[] = [];
    const errors: Array<{ fileId: string; error: string; code?: string }> = [];

    for (const fileId of rawIds) {
      try {
        const processed = await processGoogleDrivePdfWithGemini({
          fileId,
          googleAccessToken: googleToken,
          actorUid: req.user.uid,
          actorEmail: req.user.email,
          sourceType,
          subjectId: typeof body.subjectId === 'string' ? body.subjectId.trim() || undefined : undefined,
          subjectName: typeof body.subjectName === 'string' ? body.subjectName.trim() || undefined : undefined,
          gradeId: typeof body.gradeId === 'string' ? body.gradeId.trim() || undefined : undefined,
          gradeLabel: typeof body.gradeLabel === 'string' ? body.gradeLabel.trim() || undefined : undefined,
          branchId: typeof body.branchId === 'string' ? body.branchId.trim() || undefined : undefined,
          chapterId: typeof body.chapterId === 'string' ? body.chapterId.trim() || undefined : undefined,
          unitId: typeof body.unitId === 'string' ? body.unitId.trim() || undefined : undefined,
          lessonId: typeof body.lessonId === 'string' ? body.lessonId.trim() || undefined : undefined,
          defaultYear: body.defaultYear ? Number(body.defaultYear) : undefined,
          defaultRound: typeof body.defaultRound === 'string' ? body.defaultRound.trim() || undefined : undefined,
          publishImmediately: body.publishImmediately === true,
        });
        results.push(processed);
      } catch (err: any) {
        if (err instanceof DriveApiClientError && err.status === 401) {
          return res.status(401).json({ error: err.message, code: err.code });
        }
        errors.push({
          fileId,
          error: err?.message || 'تعذر معالجة ملف PDF المحدد.',
          code: err?.code,
        });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      const firstErr = errors[0];
      const msgLower = String(firstErr.error || '').toLowerCase();
      const status =
        firstErr.code === 'UNSUPPORTED_MIME_TYPE' || firstErr.code === 'INVALID_DRIVE_FILE_ID'
          ? 400
          : msgLower.includes('timeout')
          ? 504
          : 500;
      return res.status(status).json({ error: firstErr.error, code: firstErr.code, errors });
    }

    const totalEquations = results.reduce((acc, r) => acc + (r.equations?.length || 0), 0);
    const totalQuestions = results.reduce((acc, r) => acc + (r.questions?.length || 0), 0);

    return res.json({
      processedCount: results.length,
      failedCount: errors.length,
      totalEquations,
      totalQuestions,
      // Primary extraction for single-file calls + full results array for batch calls
      extraction: results[0]?.extraction || null,
      equations: results.flatMap((r) => r.equations || []),
      questions: results.flatMap((r) => r.questions || []),
      results,
      errors,
    });
  }
);

/**
 * POST /api/drive-pdf/process-upload
 * Accepts chunked uploadIds (up to 1 GB each) or inline base64 PDF file(s) from the admin/teacher device (up to 3 files),
 * runs topic-by-topic classification + multi-mode simplified Gemini extraction, and persists to Firestore.
 */
drivePdfRouter.post(
  '/process-upload',
  requireRoles(extractionAdminRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    const uploadIds: string[] = Array.isArray(body.uploadIds)
      ? body.uploadIds.map((id: any) => String(id || '').trim()).filter(Boolean)
      : typeof body.uploadId === 'string' && body.uploadId.trim()
      ? [body.uploadId.trim()]
      : [];

    const filesList: Array<{ fileName: string; fileBase64: string }> = Array.isArray(body.files)
      ? body.files
          .filter((f: any) => f && typeof f.fileBase64 === 'string' && f.fileBase64.trim())
          .map((f: any) => ({
            fileName: String(f.fileName || 'uploaded.pdf').trim(),
            fileBase64: String(f.fileBase64),
          }))
      : typeof body.fileBase64 === 'string' && body.fileBase64.trim()
      ? [
          {
            fileName: String(body.fileName || 'uploaded.pdf').trim(),
            fileBase64: String(body.fileBase64),
          },
        ]
      : [];

    const totalSubmitted = uploadIds.length + filesList.length;
    if (totalSubmitted === 0 || totalSubmitted > 3) {
      return res.status(400).json({
        error: 'يرجى رفع ما بين 1 و 3 ملفات PDF صالحة (بحد أقصى 1 جيجابايت للملف الواحد).',
      });
    }

    const sourceType: DriveExtractionSourceType = ALLOWED_SOURCE_TYPES.has(body.sourceType)
      ? body.sourceType
      : 'general_math';

    const commonMeta = {
      actorUid: req.user.uid,
      actorEmail: req.user.email,
      sourceType,
      subjectId: typeof body.subjectId === 'string' ? body.subjectId.trim() || undefined : undefined,
      subjectName: typeof body.subjectName === 'string' ? body.subjectName.trim() || undefined : undefined,
      gradeId: typeof body.gradeId === 'string' ? body.gradeId.trim() || undefined : undefined,
      gradeLabel: typeof body.gradeLabel === 'string' ? body.gradeLabel.trim() || undefined : undefined,
      branchId: typeof body.branchId === 'string' ? body.branchId.trim() || undefined : undefined,
      chapterId: typeof body.chapterId === 'string' ? body.chapterId.trim() || undefined : undefined,
      unitId: typeof body.unitId === 'string' ? body.unitId.trim() || undefined : undefined,
      lessonId: typeof body.lessonId === 'string' ? body.lessonId.trim() || undefined : undefined,
      defaultYear: body.defaultYear ? Number(body.defaultYear) : undefined,
      defaultRound: typeof body.defaultRound === 'string' ? body.defaultRound.trim() || undefined : undefined,
      publishImmediately: body.publishImmediately === true,
    };

    const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
    const results: any[] = [];
    const errors: Array<{ fileId: string; error: string; code?: string }> = [];

    for (const uploadId of uploadIds) {
      try {
        const processed = await processUploadedSessionPdfWithGemini({
          uploadId,
          isAdmin,
          ...commonMeta,
        });
        results.push(processed);
      } catch (err: any) {
        errors.push({
          fileId: uploadId,
          error: err?.message || 'تعذر تحليل ملف PDF المرفوع.',
          code: err?.code,
        });
      }
    }

    for (const item of filesList) {
      try {
        const processed = await processUploadedPdfWithGemini({
          fileName: item.fileName,
          fileBase64: item.fileBase64,
          ...commonMeta,
        });
        results.push(processed);
      } catch (err: any) {
        errors.push({
          fileId: item.fileName,
          error: err?.message || `تعذر تحليل ملف "${item.fileName}".`,
          code: err?.code,
        });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      const firstErr = errors[0];
      const msgLower = String(firstErr.error || '').toLowerCase();
      const status =
        msgLower.includes('ليس ملف pdf') || msgLower.includes('تجاوز') || msgLower.includes('فارغة')
          ? 400
          : msgLower.includes('timeout')
          ? 504
          : 500;
      return res.status(status).json({ error: firstErr.error, code: firstErr.code, errors });
    }

    const totalEquations = results.reduce((acc, r) => acc + (r.equations?.length || 0), 0);
    const totalQuestions = results.reduce((acc, r) => acc + (r.questions?.length || 0), 0);

    return res.json({
      processedCount: results.length,
      failedCount: errors.length,
      totalEquations,
      totalQuestions,
      extraction: results[0]?.extraction || null,
      equations: results.flatMap((r) => r.equations || []),
      questions: results.flatMap((r) => r.questions || []),
      results,
      errors,
    });
  }
);

/**
 * GET /api/drive-pdf/extractions
 * Lists stored Drive PDF extraction jobs.
 */
drivePdfRouter.get(
  '/extractions',
  requireRoles(staffViewerRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Number(req.query.limit || 25);
      const list = await listDrivePdfExtractions(limit);
      return res.json({ extractions: list });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر تحميل سجل معالجات Google Drive.' });
    }
  }
);

/**
 * GET /api/drive-pdf/extractions/:id
 * Fetches a single extraction record along with its structured mathEquations and questionBank items.
 */
drivePdfRouter.get(
  '/extractions/:id',
  requireRoles(staffViewerRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const detail = await getDrivePdfExtractionDetail(req.params.id);
      if (!detail) {
        return res.status(404).json({ error: 'سجل الاستخلاص غير موجود.' });
      }
      return res.json(detail);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر تحميل تفاصيل الاستخلاص.' });
    }
  }
);

/**
 * PATCH /api/drive-pdf/extractions/:id/publish
 * Atomically publishes or reverts to draft all math equations and questions from an extraction job.
 */
drivePdfRouter.patch(
  '/extractions/:id/publish',
  requireRoles(extractionAdminRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetStatus = req.body?.status === 'draft' ? 'draft' : 'published';
      const counts = await setExtractionPublishStatus(req.params.id, targetStatus);
      return res.json({
        success: true,
        status: targetStatus,
        ...counts,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر تحديث حالة نشر مخرجات الملف.' });
    }
  }
);

/**
 * DELETE /api/drive-pdf/extractions/:id
 * Deletes an extraction job and all linked equations/questions stored in Firestore.
 */
drivePdfRouter.delete(
  '/extractions/:id',
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const deletedCount = await deleteExtractionAndRecords(req.params.id);
      return res.json({ success: true, deletedCount });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'تعذر حذف سجل الاستخلاص.' });
    }
  }
);

/**
 * GET /api/drive-pdf/equations
 * Queries stored math equations from Firestore. Students receive only published records.
 */
drivePdfRouter.get('/equations', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const staff = await isStaffUid(req.user.uid, req.user.email);
    const includeUnpublished = staff && req.query.includeUnpublished === 'true';
    const equations = await listMathEquations({
      chapterId: typeof req.query.chapterId === 'string' ? req.query.chapterId : undefined,
      lessonId: typeof req.query.lessonId === 'string' ? req.query.lessonId : undefined,
      extractionId: typeof req.query.extractionId === 'string' ? req.query.extractionId : undefined,
      status:
        req.query.status === 'draft' || req.query.status === 'published'
          ? req.query.status
          : undefined,
      includeUnpublished,
    });
    return res.json({ equations });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'تعذر جلب المعادلات الرياضية المخزنة.' });
  }
});

/**
 * POST /api/drive-pdf/generate-exam-from-ministerial
 * Generates new exam/practice questions modeled on available ministerial questions
 * with tiered common mistake guidance and saves them in Firestore questionBank.
 */
drivePdfRouter.post(
  '/generate-exam-from-ministerial',
  requireRoles(extractionAdminRoles),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body || {};
      const result = await generateExamQuestionsFromMinisterial({
        extractionId:
          typeof body.extractionId === 'string' ? body.extractionId.trim() || undefined : undefined,
        questionIds: Array.isArray(body.questionIds)
          ? body.questionIds.map((id: any) => String(id || '').trim()).filter(Boolean)
          : undefined,
        chapterId: typeof body.chapterId === 'string' ? body.chapterId.trim() || undefined : undefined,
        topic: typeof body.topic === 'string' ? body.topic.trim() || undefined : undefined,
        count: body.count ? Number(body.count) : 3,
        targetDifficulty:
          body.targetDifficulty === 'easy' ||
          body.targetDifficulty === 'medium' ||
          body.targetDifficulty === 'hard' ||
          body.targetDifficulty === 'mixed'
            ? body.targetDifficulty
            : 'mixed',
        questionType:
          body.questionType === 'multiple_choice' ||
          body.questionType === 'essay' ||
          body.questionType === 'numerical'
            ? body.questionType
            : 'multiple_choice',
        focusNote: typeof body.focusNote === 'string' ? body.focusNote.trim() || undefined : undefined,
        publishImmediately: body.publishImmediately === true,
        actorUid: req.user.uid,
      });

      return res.json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      const msg = String(err?.message || 'تعذر توليد الأسئلة الاختبارية.');
      const status = msg.includes('لا توجد أسئلة') ? 400 : 500;
      return res.status(status).json({ error: msg });
    }
  }
);
