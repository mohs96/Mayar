import express, { Response } from 'express';
import crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '../lib/firebaseAdmin';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import { maskPhoneNumber, publicCodeCheckLimiter } from '../middleware/security';

export const studentsRouter = express.Router();
studentsRouter.use(express.json({ limit: '25mb' }));

// Ambiguity-free Crockford/Alphanumeric alphabet (omits 0, O, 1, I)
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const SAFE_CODE_RE = /^[A-Z0-9_-]{3,64}$/;

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

function normalizeArabicDigits(raw: unknown): string {
  return String(raw || '')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
}

function generateRandomSegment(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateUniqueCandidateCode(prefix: string, academicYear: string, segLen = 4): string {
  const s1 = generateRandomSegment(segLen);
  const s2 = generateRandomSegment(segLen);
  if (academicYear) {
    return `${prefix}-${academicYear}-${s1}-${s2}`;
  }
  return `${prefix}-${s1}-${s2}`;
}

function normalizeCodeToken(raw: unknown): string {
  return normalizeArabicDigits(raw)
    .trim()
    .toUpperCase()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function normalizePhoneToken(raw: unknown): string {
  return normalizeArabicDigits(raw).trim().replace(/[\s()-]/g, '').slice(0, 32);
}

function normalizeGenderToken(raw: unknown): 'male' | 'female' | undefined {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return undefined;
  if (s === 'male' || s === 'm' || s === 'ذكر' || s === 'طالب') return 'male';
  if (s === 'female' || s === 'f' || s === 'أنثى' || s === 'انثى' || s === 'طالبة') return 'female';
  return undefined;
}

function parseOptionalExpiresAt(raw: unknown): string | undefined {
  const str = String(raw || '').trim();
  if (!str) return undefined;
  const parsed = new Date(str.length === 10 ? `${str}T23:59:59.999Z` : str);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString();
}

function serializeIso(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (typeof val.seconds === 'number') return new Date(val.seconds * 1000).toISOString();
  if (typeof val._seconds === 'number') return new Date(val._seconds * 1000).toISOString();
  return '';
}

/**
 * POST /api/students/check-code
 * Public / student-facing code preview & verification before registration/activation.
 * Returns validity + any pre-assigned roster/batch/group metadata
 * without leaking internal UIDs or private email records.
 */
studentsRouter.post('/check-code', publicCodeCheckLimiter, async (req, res: Response) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'خدمة قاعدة البيانات غير متاحة حالياً.' });
  }

  const rawCode = normalizeCodeToken(req.body?.code);
  if (!rawCode || !SAFE_CODE_RE.test(rawCode)) {
    return res.status(400).json({
      valid: false,
      error: 'صيغة كود التفعيل غير صالحة. يرجى التأكد من الأحرف والأرقام والشرطات.',
    });
  }

  let hasAuthenticatedSession = false;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ') && adminAuth) {
    const bearer = authHeader.split('Bearer ')[1]?.trim();
    if (bearer) {
      try {
        await adminAuth.verifyIdToken(bearer);
        hasAuthenticatedSession = true;
      } catch {
        hasAuthenticatedSession = false;
      }
    }
  }

  try {
    const codeDoc = await adminDb.collection('studentCodes').doc(rawCode).get();
    if (!codeDoc.exists) {
      return res.status(404).json({
        valid: false,
        error: 'كود التفعيل غير مسجل في المنصة. يرجى مراجعة الإدارة للتأكد من صحة الكود.',
      });
    }

    const data = codeDoc.data() || {};
    if (data.status !== 'unused') {
      return res.status(409).json({
        valid: false,
        status: data.status,
        error:
          data.status === 'used' || data.status === 'active'
            ? 'هذا الكود تم استخدامه وتفعيله مسبقاً.'
            : data.status === 'revoked' || data.status === 'suspended'
            ? 'هذا الكود تم إيقافه من قبل الإدارة حالياً.'
            : 'هذا الكود موقوف أو منتهي الصلاحية حالياً.',
      });
    }

    const expiresAtIso = serializeIso(data.expiresAt);
    if (expiresAtIso) {
      const expMs = new Date(expiresAtIso).getTime();
      if (!Number.isNaN(expMs) && expMs < Date.now()) {
        return res.status(410).json({
          valid: false,
          status: 'expired',
          error: 'انتهت صلاحية كود التفعيل هذا. يرجى التواصل مع الإدارة لتجديده.',
        });
      }
    }

    const groupId = typeof data.groupId === 'string' ? data.groupId.trim() : '';
    let groupName = '';
    if (groupId) {
      try {
        const groupSnap = await adminDb.collection('studentGroups').doc(groupId).get();
        if (groupSnap.exists) {
          groupName = String(groupSnap.data()?.name || '').trim();
        }
      } catch {
        // Non-fatal group lookup
      }
    }

    const rawPhone = String(data.phone || '').trim();

    return res.json({
      valid: true,
      code: data.code || rawCode,
      status: data.status,
      academicYear: data.academicYear || '',
      ...(hasAuthenticatedSession && data.batchId ? { batchId: data.batchId } : {}),
      expiresAt: expiresAtIso || undefined,
      preassigned: {
        fullName: data.assignedStudentName || '',
        gender: normalizeGenderToken(data.gender),
        governorate: data.governorate || '',
        school: data.school || '',
        phone: hasAuthenticatedSession ? rawPhone : '',
        maskedPhone: rawPhone ? maskPhoneNumber(rawPhone) : '',
        branch: data.branch || 'scientific',
        groupId: groupId || undefined,
        groupName: groupName || undefined,
      },
    });
  } catch (err: any) {
    console.error('Error checking student code:', err);
    return res.status(500).json({ valid: false, error: 'تعذر التحقق من الكود حالياً.' });
  }
});

/**
 * POST /api/students/codes/bulk-generate
 * Generates 1 to 50,000 completely unique, non-sequential high-entropy activation codes
 * using parallel Admin SDK collision verification and chunked WriteBatches.
 */
studentsRouter.post(
  '/codes/bulk-generate',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const body = req.body || {};
    const count = Math.floor(Number(body.count || 0));
    if (!Number.isFinite(count) || count < 1 || count > 50000) {
      return res.status(400).json({
        error: 'يجب أن يكون عدد الأكواد المطلوبة بين 1 و 50,000 كود في الدفعة الواحدة.',
      });
    }

    const prefix =
      normalizeArabicDigits(body.prefix || 'MYR')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 12) || 'MYR';

    const academicYear = normalizeArabicDigits(body.academicYear || '27')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);

    const batchLabel = String(body.batchLabel || '').trim().slice(0, 120);
    const notes = String(body.notes || '').trim().slice(0, 300);
    const groupId = String(body.groupId || '').trim().slice(0, 120);
    const defaultGovernorate = String(body.defaultGovernorate || '').trim().slice(0, 80);
    const defaultBranch = String(body.defaultBranch || '').trim().slice(0, 64);
    const expiresAt = parseOptionalExpiresAt(body.expiresAt);
    const requestedBatchId = String(body.batchId || '').trim();
    const appendToBatch = Boolean(body.appendToBatch && requestedBatchId);

    if (body.expiresAt && !expiresAt) {
      return res.status(400).json({ error: 'صيغة تاريخ انتهاء الصلاحية غير صالحة.' });
    }
    if (requestedBatchId && !/^BATCH-[A-Z0-9-]+$/.test(requestedBatchId)) {
      return res.status(400).json({ error: 'صيغة معرف الدفعة غير صالحة.' });
    }

    const nowIso = new Date().toISOString();
    const batchId =
      requestedBatchId ||
      `BATCH-${Date.now().toString(36).toUpperCase()}-${generateRandomSegment(4)}`;

    try {
      let groupName = '';
      if (groupId) {
        const groupSnap = await adminDb.collection('studentGroups').doc(groupId).get();
        if (groupSnap.exists) {
          groupName = String(groupSnap.data()?.name || '').trim();
        }
      }

      const generatedSet = new Set<string>();
      const acceptedCodes: string[] = [];
      const segLen = count > 25000 ? 5 : 4;
      const maxAttempts = Math.min(count + 2000, count * 2 + 100);
      let attempts = 0;

      // Generate unique candidates locally (32^8 > 1.09 trillion combinations)
      const candidates: string[] = [];
      while (candidates.length < count && attempts < maxAttempts) {
        attempts++;
        const candidate = generateUniqueCandidateCode(prefix, academicYear, segLen);
        if (!generatedSet.has(candidate)) {
          generatedSet.add(candidate);
          candidates.push(candidate);
        }
      }

      if (candidates.length < count) {
        return res.status(500).json({
          error: 'تعذر توليد كامل العدد الفريد المطلوب من الأكواد. يرجى المحاولة مجدداً.',
        });
      }

      // Stream writes via Firestore BulkWriter with automatic adaptive concurrency
      // and collision retry if ALREADY_EXISTS (gRPC code 6) occurs.
      const bulkWriter = adminDb.bulkWriter();
      let fatalWriteError: Error | null = null;

      const buildCodePayload = (codeStr: string) => ({
        id: codeStr,
        code: codeStr,
        status: 'unused',
        academicYear,
        batchId,
        importSource: 'bulk_generator',
        ...(groupId ? { groupId } : {}),
        ...(defaultGovernorate ? { governorate: defaultGovernorate } : {}),
        ...(defaultBranch ? { branch: defaultBranch } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        ...(notes ? { notes } : {}),
        createdBy: req.user.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      const pendingWrites: Promise<void>[] = [];
      const scheduleCreate = (codeStr: string, retryDepth = 0) => {
        const ref = adminDb!.collection('studentCodes').doc(codeStr);
        const p = bulkWriter
          .create(ref, buildCodePayload(codeStr))
          .then(() => {
            acceptedCodes.push(codeStr);
          })
          .catch((err: any) => {
            // ALREADY_EXISTS (code 6): swap in a fresh entropy code cleanly
            if (err?.code === 6 && retryDepth < 5) {
              let replacement = '';
              for (let r = 0; r < 10; r++) {
                const next = generateUniqueCandidateCode(prefix, academicYear, segLen);
                if (!generatedSet.has(next)) {
                  generatedSet.add(next);
                  replacement = next;
                  break;
                }
              }
              if (replacement) {
                return scheduleCreate(replacement, retryDepth + 1);
              }
            }
            if (!fatalWriteError) {
              fatalWriteError = err instanceof Error ? err : new Error(String(err));
            }
          });
        pendingWrites.push(p);
      };

      for (const candidate of candidates) {
        scheduleCreate(candidate);
      }

      await Promise.all(pendingWrites);
      await bulkWriter.close();

      if (fatalWriteError && acceptedCodes.length === 0) {
        throw fatalWriteError;
      }

      const batchRef = adminDb.collection('studentCodeBatches').doc(batchId);
      if (appendToBatch) {
        await batchRef.set(
          {
            id: batchId,
            batchId,
            count: FieldValue.increment(acceptedCodes.length),
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } else {
        await Promise.all([
          batchRef.set(
            {
              id: batchId,
              batchId,
              label:
                batchLabel ||
                `دفعة ${prefix}${academicYear ? '-' + academicYear : ''} (${Math.max(
                  acceptedCodes.length,
                  Math.floor(Number(body.totalExpectedCount || 0))
                ).toLocaleString('en-US')} كود)`,
              count: acceptedCodes.length,
              prefix,
              academicYear,
              ...(groupId ? { groupId, groupName } : {}),
              ...(defaultGovernorate ? { governorate: defaultGovernorate } : {}),
              ...(expiresAt ? { expiresAt } : {}),
              importSource: 'bulk_generator',
              notes: notes || '',
              createdBy: req.user.uid,
              createdByEmail: req.user.email || '',
              createdAt: nowIso,
              updatedAt: nowIso,
            },
            { merge: true }
          ),
          adminDb.collection('auditLogs').add({
            actorUid: req.user.uid,
            actorRole: req.userRole || 'admin',
            action: 'BULK_GENERATE_UNIQUE_CODES',
            targetType: 'studentCodes',
            targetId: batchId,
            metadata: {
              count: acceptedCodes.length,
              prefix,
              academicYear,
              groupId: groupId || null,
              expiresAt: expiresAt || null,
              batchLabel: batchLabel || null,
            },
            createdAt: nowIso,
          }),
        ]);
      }

      // If caller passed totalExpectedCount across chunks, ensure label reflects final batch count
      if (appendToBatch && batchLabel) {
        await batchRef.set({ label: batchLabel }, { merge: true }).catch(() => {});
      }

      return res.json({
        success: true,
        batchId,
        count: acceptedCodes.length,
        prefix,
        academicYear,
        ...(groupId ? { groupId, groupName } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        createdAt: nowIso,
        codes: acceptedCodes,
      });
    } catch (err: any) {
      console.error('Error in bulk-generate student codes:', err);
      const errMsg = String(err?.message || '');
      if (errMsg.toLowerCase().includes('quota exceeded') || err?.code === 8) {
        return res.status(429).json({
          error: 'تم تجاوز حصة الكتابة اليومية المجانية في قاعدة البيانات. يرجى تقليل حجم الدفعة أو ترقية الخطة.',
        });
      }
      return res.status(500).json({
        error: err?.message || 'حدث خطأ أثناء توليد دفعة الأكواد على الخادم.',
      });
    }
  }
);

/**
 * PATCH /api/students/codes/:code/status
 * Allows admins to revoke an unused code or restore a revoked code back to unused.
 */
studentsRouter.patch(
  '/codes/:code/status',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const rawCode = normalizeCodeToken(req.params.code);
    const nextStatus = String(req.body?.status || '').trim();
    if (!rawCode || !SAFE_CODE_RE.test(rawCode)) {
      return res.status(400).json({ error: 'صيغة الكود غير صالحة.' });
    }
    if (nextStatus !== 'unused' && nextStatus !== 'revoked') {
      return res.status(400).json({ error: 'الحالة المسموح بها هي unused أو revoked فقط.' });
    }

    try {
      const ref = adminDb.collection('studentCodes').doc(rawCode);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'الكود غير موجود في السجلات.' });
      }
      const data = snap.data() || {};
      if (data.status === 'used' || data.status === 'active') {
        return res.status(409).json({
          error: 'لا يمكن تغيير حالة كود مفعّل ومربوط بطالب بالفعل.',
        });
      }

      const nowIso = new Date().toISOString();
      await Promise.all([
        ref.update({
          status: nextStatus,
          updatedAt: nowIso,
        }),
        adminDb.collection('auditLogs').add({
          actorUid: req.user.uid,
          actorRole: req.userRole || 'admin',
          action: nextStatus === 'revoked' ? 'REVOKE_STUDENT_CODE' : 'RESTORE_STUDENT_CODE',
          targetType: 'studentCode',
          targetId: rawCode,
          createdAt: nowIso,
        }),
      ]);

      return res.json({ success: true, code: rawCode, status: nextStatus, updatedAt: nowIso });
    } catch (err: any) {
      console.error('Error updating student code status:', err);
      return res.status(500).json({ error: 'تعذر تحديث حالة الكود.' });
    }
  }
);

/**
 * POST /api/students/import-roster
 * Imports structured Excel / CSV / Google Sheets student roster rows:
 * Columns: fullName (اسم الطالب), code (الكود), governorate (المحافظة), school (المدرسة)
 * Creates or updates pre-assigned studentCodes records linked to those exact codes.
 */
studentsRouter.post(
  '/import-roster',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const body = req.body || {};
    const rawRows: any[] = Array.isArray(body.rows) ? body.rows : [];
    const source: 'excel' | 'csv' | 'google_sheets' =
      body.source === 'google_sheets' || body.source === 'csv' ? body.source : 'excel';
    const fileName = String(body.fileName || '').trim().slice(0, 200);
    const sheetId = String(body.sheetId || '').trim().slice(0, 128);
    const defaultAcademicYear = normalizeArabicDigits(body.academicYear || '2026-2027')
      .trim()
      .slice(0, 40);

    if (rawRows.length === 0 || rawRows.length > 25000) {
      return res.status(400).json({
        error: 'يجب أن يحتوي ملف الاستيراد على صف واحد إلى 25,000 صف كحد أقصى.',
      });
    }

    const nowIso = new Date().toISOString();
    const batchId = `IMP-${Date.now().toString(36).toUpperCase()}-${generateRandomSegment(4)}`;

    try {
      const seenCodes = new Set<string>();
      const validItems: Array<{
        code: string;
        fullName: string;
        gender?: 'male' | 'female';
        governorate: string;
        school: string;
        phone?: string;
        branch?: string;
        rowNumber: number;
      }> = [];
      const errors: Array<{ rowNumber: number; code?: string; reason: string }> = [];

      rawRows.forEach((row, idx) => {
        const rowNumber = idx + 1;
        const fullName = String(row?.fullName || row?.name || '').trim().slice(0, 120);
        const code = normalizeCodeToken(row?.code);
        const gender = normalizeGenderToken(row?.gender);
        const governorate = String(row?.governorate || '').trim().slice(0, 80);
        const school = String(row?.school || '').trim().slice(0, 200);
        const phone = normalizePhoneToken(row?.phone);
        const branch = String(row?.branch || '').trim().slice(0, 64);

        if (!fullName) {
          errors.push({ rowNumber, code, reason: 'اسم الطالب مفقود' });
          return;
        }
        if (!code || !SAFE_CODE_RE.test(code)) {
          errors.push({
            rowNumber,
            code,
            reason: 'الكود مفقود أو يحتوي على رموز غير مسموحة (المسموح: أحرف إنجليزية وأرقام و - / _)',
          });
          return;
        }
        if (seenCodes.has(code)) {
          errors.push({ rowNumber, code, reason: 'كود مكرر داخل الملف' });
          return;
        }
        seenCodes.add(code);
        validItems.push({
          code,
          fullName,
          gender,
          governorate,
          school,
          phone: phone || undefined,
          branch: branch || undefined,
          rowNumber,
        });
      });

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      // Process in chunks of 400 (getAll + batched write)
      const CHUNK = 400;
      for (let i = 0; i < validItems.length; i += CHUNK) {
        const slice = validItems.slice(i, i + CHUNK);
        const refs = slice.map((item) => adminDb!.collection('studentCodes').doc(item.code));
        const existingSnaps = await adminDb.getAll(...refs);

        const batch = adminDb.batch();
        let writesInBatch = 0;

        for (let j = 0; j < slice.length; j++) {
          const item = slice[j];
          const snap = existingSnaps[j];
          const ref = refs[j];

          if (!snap.exists) {
            batch.set(ref, {
              id: item.code,
              code: item.code,
              status: 'unused',
              assignedStudentName: item.fullName,
              ...(item.gender ? { gender: item.gender } : {}),
              governorate: item.governorate,
              school: item.school,
              ...(item.phone ? { phone: item.phone } : {}),
              ...(item.branch ? { branch: item.branch } : {}),
              academicYear: defaultAcademicYear,
              batchId,
              importSource: source,
              createdBy: req.user.uid,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            createdCount++;
            writesInBatch++;
          } else {
            const cur = snap.data() || {};
            if (cur.status === 'unused') {
              batch.set(
                ref,
                {
                  assignedStudentName: item.fullName,
                  ...(item.gender ? { gender: item.gender } : {}),
                  governorate: item.governorate,
                  school: item.school,
                  ...(item.phone ? { phone: item.phone } : {}),
                  ...(item.branch ? { branch: item.branch } : {}),
                  batchId,
                  importSource: source,
                  updatedAt: nowIso,
                },
                { merge: true }
              );
              updatedCount++;
              writesInBatch++;
            } else {
              skippedCount++;
              errors.push({
                rowNumber: item.rowNumber,
                code: item.code,
                reason: 'الكود مفعّل مسبقاً ولا يمكن استبدال بياناته',
              });
            }
          }
        }

        if (writesInBatch > 0) {
          await batch.commit();
        }
      }

      const logRef = adminDb.collection('studentImportLogs').doc();
      const errorCount = errors.length;
      const importStatus =
        createdCount + updatedCount === 0 && errorCount > 0
          ? 'failed'
          : errorCount > 0
          ? 'partial'
          : 'completed';

      await Promise.all([
        logRef.set({
          id: logRef.id,
          source,
          fileName: fileName || undefined,
          sheetId: sheetId || undefined,
          batchId,
          importedBy: req.user.uid,
          startedAt: nowIso,
          completedAt: new Date().toISOString(),
          totalRows: rawRows.length,
          createdCount,
          updatedCount,
          skippedCount,
          errorCount,
          status: importStatus,
          errors: errors.slice(0, 100),
        }),
        adminDb.collection('studentCodeBatches').doc(batchId).set({
          id: batchId,
          batchId,
          label: fileName ? `استيراد: ${fileName}` : `استيراد شيت (${createdCount + updatedCount} طالب)`,
          count: createdCount + updatedCount,
          academicYear: defaultAcademicYear,
          importSource: source,
          createdBy: req.user.uid,
          createdByEmail: req.user.email || '',
          createdAt: nowIso,
        }),
        adminDb.collection('auditLogs').add({
          actorUid: req.user.uid,
          actorRole: req.userRole || 'admin',
          action: 'IMPORT_STUDENT_ROSTER',
          targetType: 'studentCodes',
          targetId: batchId,
          metadata: {
            source,
            fileName: fileName || null,
            totalRows: rawRows.length,
            createdCount,
            updatedCount,
            skippedCount,
            errorCount,
          },
          createdAt: nowIso,
        }),
      ]);

      return res.json({
        success: true,
        logId: logRef.id,
        batchId,
        totalRows: rawRows.length,
        createdCount,
        updatedCount,
        skippedCount,
        errorCount,
        errors: errors.slice(0, 100),
      });
    } catch (err: any) {
      console.error('Error importing student roster:', err);
      return res.status(500).json({
        error: err?.message || 'تعذر تنفيذ الاستيراد على الخادم.',
      });
    }
  }
);

/**
 * GET /api/students/codes/stats
 * Uses Firestore aggregation count() queries so 10,000+ codes cost minimal reads.
 */
studentsRouter.get(
  '/codes/stats',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'supervisor', 'teacher', 'editor']),
  async (_req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }
    try {
      const codesCol = adminDb.collection('studentCodes');
      const [totalSnap, unusedSnap, usedSnap, revokedSnap, batchesSnap] = await Promise.all([
        codesCol.count().get(),
        codesCol.where('status', '==', 'unused').count().get(),
        codesCol.where('status', '==', 'used').count().get(),
        codesCol.where('status', '==', 'revoked').count().get(),
        adminDb.collection('studentCodeBatches').orderBy('createdAt', 'desc').limit(30).get(),
      ]);

      return res.json({
        total: totalSnap.data().count,
        unused: unusedSnap.data().count,
        used: usedSnap.data().count,
        revoked: revokedSnap.data().count,
        batches: batchesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch (err: any) {
      console.error('Error loading code stats:', err);
      return res.status(500).json({ error: 'تعذر تحميل إحصائيات الأكواد.' });
    }
  }
);

/**
 * GET /api/students/codes
 * Paginated / filtered listing for 10,000–50,000+ codes scale.
 */
studentsRouter.get(
  '/codes',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'supervisor', 'teacher', 'editor']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const limitNum = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
    const statusFilter = String(req.query.status || '').trim();
    const batchIdFilter = String(req.query.batchId || '').trim();
    const search = normalizeArabicDigits(req.query.search || '').trim();
    const governorateFilter = String(req.query.governorate || '').trim();
    const cursorCode = String(req.query.cursor || '').trim();

    try {
      // Exact code lookup optimization (honoring active filters if set)
      const searchCode = normalizeCodeToken(search);
      if (search && SAFE_CODE_RE.test(searchCode)) {
        const directSnap = await adminDb.collection('studentCodes').doc(searchCode).get();
        if (directSnap.exists) {
          const d = directSnap.data() || {};
          const matchesStatus = !statusFilter || d.status === statusFilter;
          const matchesBatch = !batchIdFilter || d.batchId === batchIdFilter;
          const matchesGov = !governorateFilter || String(d.governorate || '').includes(governorateFilter);
          if (matchesStatus && matchesBatch && matchesGov) {
            return res.json({
              codes: [
                {
                  id: directSnap.id,
                  ...d,
                  createdAt: serializeIso(d.createdAt),
                  updatedAt: serializeIso(d.updatedAt),
                  activatedAt: serializeIso(d.activatedAt) || undefined,
                  expiresAt: serializeIso(d.expiresAt) || undefined,
                },
              ],
              nextCursor: null,
            });
          }
          return res.json({ codes: [], nextCursor: null });
        }
      }

      let q: FirebaseFirestore.Query = adminDb.collection('studentCodes');
      if (batchIdFilter) {
        q = q.where('batchId', '==', batchIdFilter);
      } else if (statusFilter) {
        q = q.where('status', '==', statusFilter);
      }

      const hasClientFilter = Boolean(search || governorateFilter || (statusFilter && batchIdFilter));
      if (!batchIdFilter && !statusFilter) {
        q = q.orderBy('createdAt', 'desc');
        if (cursorCode) {
          const cursorSnap = await adminDb.collection('studentCodes').doc(cursorCode).get();
          if (cursorSnap.exists) {
            q = q.startAfter(cursorSnap);
          }
        }
      }

      const fetchLimit = hasClientFilter ? 800 : limitNum;
      const snap = await q.limit(fetchLimit).get();

      let items = snap.docs.map((doc) => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          ...d,
          createdAt: serializeIso(d.createdAt),
          updatedAt: serializeIso(d.updatedAt),
          activatedAt: serializeIso(d.activatedAt) || undefined,
          expiresAt: serializeIso(d.expiresAt) || undefined,
        } as Record<string, any>;
      });

      if (statusFilter && batchIdFilter) {
        items = items.filter((item) => item.status === statusFilter);
      }
      if (governorateFilter) {
        items = items.filter((item) =>
          String(item.governorate || '').includes(governorateFilter)
        );
      }
      if (search) {
        const sLower = search.toLowerCase();
        items = items.filter(
          (item) =>
            String(item.code || '').toLowerCase().includes(sLower) ||
            String(item.assignedStudentName || '').toLowerCase().includes(sLower) ||
            String(item.activatedByName || '').toLowerCase().includes(sLower) ||
            String(item.school || '').toLowerCase().includes(sLower) ||
            String(item.governorate || '').toLowerCase().includes(sLower) ||
            String(item.phone || '').toLowerCase().includes(sLower)
        );
      }

      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const paged = items.slice(0, limitNum);
      const nextCursor =
        !hasClientFilter && !batchIdFilter && !statusFilter && snap.docs.length === fetchLimit
          ? snap.docs[snap.docs.length - 1].id
          : null;

      return res.json({
        codes: paged,
        nextCursor,
      });
    } catch (err: any) {
      console.error('Error listing student codes:', err);
      return res.status(500).json({ error: 'تعذر تحميل قائمة الأكواد.' });
    }
  }
);

/**
 * GET /api/students/codes/export
 * Exports up to 50,000 codes (filtered by batchId or status) for fast Excel/CSV export.
 */
studentsRouter.get(
  '/codes/export',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const batchId = String(req.query.batchId || '').trim();
    const statusFilter = String(req.query.status || '').trim();

    try {
      let q: FirebaseFirestore.Query = adminDb.collection('studentCodes');
      if (batchId) q = q.where('batchId', '==', batchId);
      else if (statusFilter) q = q.where('status', '==', statusFilter);

      const snap = await q.limit(50000).get();
      let docs = snap.docs;
      if (batchId && statusFilter) {
        docs = docs.filter((doc) => doc.data()?.status === statusFilter);
      }

      const rows = docs.map((doc) => {
        const d = doc.data() || {};
        return {
          code: d.code || doc.id,
          status: d.status || 'unused',
          assignedStudentName: d.assignedStudentName || d.activatedByName || '',
          governorate: d.governorate || '',
          school: d.school || '',
          phone: d.phone || '',
          academicYear: d.academicYear || '',
          groupId: d.groupId || '',
          batchId: d.batchId || '',
          expiresAt: serializeIso(d.expiresAt),
          createdAt: serializeIso(d.createdAt),
          activatedAt: serializeIso(d.activatedAt),
        };
      });

      return res.json({ rows, count: rows.length });
    } catch (err: any) {
      console.error('Error exporting student codes:', err);
      return res.status(500).json({ error: 'تعذر تصدير الأكواد حالياً.' });
    }
  }
);

/**
 * GET /api/students/list
 * Returns student roster with governorate/school/branch/status filters.
 */
studentsRouter.get(
  '/list',
  authenticateFirebaseUser,
  requireRoles(['admin', 'super_admin', 'supervisor', 'teacher', 'editor']),
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'Database service unavailable' });
    }

    const search = normalizeArabicDigits(req.query.search || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim();
    const groupFilter = String(req.query.groupId || '').trim();
    const governorateFilter = String(req.query.governorate || '').trim();

    try {
      let q: FirebaseFirestore.Query = adminDb.collection('students');
      if (groupFilter) q = q.where('groupId', '==', groupFilter);
      else if (statusFilter) q = q.where('status', '==', statusFilter);

      const snap = await q.limit(2500).get();
      let students = snap.docs.map((doc) => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          ...d,
          createdAt: serializeIso(d.createdAt),
          updatedAt: serializeIso(d.updatedAt),
          activatedAt: serializeIso(d.activatedAt) || undefined,
        } as Record<string, any>;
      });

      if (statusFilter && groupFilter) {
        students = students.filter((s) => s.status === statusFilter);
      }
      if (governorateFilter) {
        students = students.filter((s) => String(s.governorate || '') === governorateFilter);
      }
      if (search) {
        students = students.filter(
          (s) =>
            String(s.fullName || '').toLowerCase().includes(search) ||
            String(s.studentCode || '').toLowerCase().includes(search) ||
            String(s.school || '').toLowerCase().includes(search) ||
            String(s.governorate || '').toLowerCase().includes(search) ||
            String(s.phone || '').toLowerCase().includes(search) ||
            String(s.email || '').toLowerCase().includes(search)
        );
      }

      students.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return res.json({ students });
    } catch (err: any) {
      console.error('Error listing students:', err);
      return res.status(500).json({ error: 'تعذر تحميل قائمة الطلاب.' });
    }
  }
);
