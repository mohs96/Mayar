import express from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb, getAdminDiagnostics } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';
import { authenticateFirebaseUser, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import { codeActivationLimiter } from '../middleware/security';

export const authRouter = express.Router();
authRouter.use(express.json());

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

function classifyAuthLookupError(error: any): {
  status: number;
  code: string;
  message: string;
} {
  const rawCode = error?.code;
  const msg = String(error?.message || '').toLowerCase();

  if (
    msg.includes('could not load the default credentials') ||
    msg.includes('could not refresh access token') ||
    msg.includes('invalid_grant') ||
    msg.includes('invalid jwt') ||
    rawCode === 16 ||
    rawCode === 'UNAUTHENTICATED'
  ) {
    return {
      status: 503,
      code: 'FIREBASE_CREDENTIALS_ERROR',
      message: 'Firebase Admin credentials are missing or invalid [FIREBASE_CREDENTIALS_ERROR]',
    };
  }
  if (rawCode === 7 || rawCode === 'PERMISSION_DENIED' || msg.includes('permission_denied')) {
    return {
      status: 503,
      code: 'FIRESTORE_PERMISSION_DENIED',
      message: 'Server service account lacks Firestore permission [FIRESTORE_PERMISSION_DENIED]',
    };
  }
  if (rawCode === 5 || rawCode === 'NOT_FOUND' || msg.includes('does not exist')) {
    return {
      status: 503,
      code: 'FIRESTORE_DATABASE_NOT_FOUND',
      message: 'Configured Firestore database was not found [FIRESTORE_DATABASE_NOT_FOUND]',
    };
  }
  if (rawCode === 8 || rawCode === 'RESOURCE_EXHAUSTED' || msg.includes('quota exceeded')) {
    return {
      status: 503,
      code: 'FIRESTORE_QUOTA_EXCEEDED',
      message: 'Firestore quota exceeded [FIRESTORE_QUOTA_EXCEEDED]',
    };
  }
  if (rawCode === 14 || rawCode === 'UNAVAILABLE' || rawCode === 4 || rawCode === 'DEADLINE_EXCEEDED') {
    return {
      status: 503,
      code: 'FIRESTORE_UNAVAILABLE',
      message: 'Firestore service is temporarily unavailable [FIRESTORE_UNAVAILABLE]',
    };
  }
  return {
    status: 500,
    code: 'AUTH_LOOKUP_FAILED',
    message: 'Internal server error during authentication lookup [AUTH_LOOKUP_FAILED]',
  };
}

/**
 * GET /api/auth/me
 * Authoritative session & role lookup endpoint.
 * Requires Firebase ID token in Authorization: Bearer <token>
 * Returns verified UID, email, role, and sanitized profile.
 */
authRouter.get('/me', authenticateFirebaseUser, async (req: AuthenticatedRequest, res) => {
  if (!adminDb) {
    const diag = getAdminDiagnostics();
    const code = diag.initErrorCode || 'ADMIN_DB_UNCONFIGURED';
    console.error(
      '[AuthMe] adminDb unavailable:',
      JSON.stringify({
        code,
        credentialSource: diag.credentialSource,
        hasServiceAccountJsonEnv: diag.hasServiceAccountJsonEnv,
        serviceAccountJsonParsed: diag.serviceAccountJsonParsed,
        hasSplitEnv: diag.hasSplitClientEmailEnv && diag.hasSplitPrivateKeyEnv,
        splitEnvParsed: diag.splitEnvParsed,
        projectId: diag.projectId,
        databaseId: diag.databaseId,
      })
    );
    return res.status(503).json({
      code,
      error: `Database service unavailable [${code}]`,
    });
  }

  let stage = 'init';
  try {
    const verifiedUid = req.user.uid;
    const verifiedEmail = req.user.email || '';

    stage = 'userRoles.get';
    let roleDoc = await adminDb.collection('userRoles').doc(verifiedUid).get();

    // Auto-provision role strictly:
    // 1. Verified platform owner email receives super_admin
    // 2. All other new registrations strictly receive least-privilege 'student' role
    if (!roleDoc.exists) {
      const isVerifiedOwner = isSuperAdminEmail(verifiedEmail, req.user.email_verified);
      const assignedRole = isVerifiedOwner ? 'super_admin' : 'student';

      stage = 'userRoles.set';
      await adminDb.collection('userRoles').doc(verifiedUid).set(
        {
          role: assignedRole,
          email: verifiedEmail,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
      stage = 'userRoles.reget';
      roleDoc = await adminDb.collection('userRoles').doc(verifiedUid).get();
    }

    const roleData = roleDoc.data();
    const role = roleData?.role;
    const validRoles = ['super_admin', 'admin', 'supervisor', 'teacher', 'editor', 'parent', 'student'];

    if (!role || !validRoles.includes(role)) {
      return res.status(403).json({
        authenticated: false,
        code: !role ? 'ROLE_NOT_FOUND' : 'INVALID_ROLE',
        error: !role ? 'No role assigned to this account' : 'Invalid role assigned to this account',
        uid: verifiedUid,
      });
    }

    const nowIso = new Date().toISOString();
    const authProvider = String(req.user?.firebase?.sign_in_provider || 'google.com').slice(0, 64);
    const tokenPicture = typeof req.user?.picture === 'string' ? req.user.picture.slice(0, 500) : '';
    const tokenName = typeof req.user?.name === 'string' ? req.user.name.trim().slice(0, 120) : '';

    let userRecordData: Record<string, any> = {};
    try {
      const userRef = adminDb.collection('users').doc(verifiedUid);
      const userSnap = await userRef.get();
      if (!userSnap.exists) {
        const initialUserDoc = {
          uid: verifiedUid,
          email: verifiedEmail.slice(0, 150),
          displayName: (tokenName || verifiedEmail.split('@')[0] || 'مستخدم').slice(0, 120),
          ...(tokenPicture ? { photoURL: tokenPicture } : {}),
          authProvider,
          role,
          loginCount: 1,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await userRef.set(initialUserDoc);
        userRecordData = initialUserDoc;
      } else {
        const existingUser = userSnap.data() || {};
        const updates: Record<string, any> = {
          role,
          authProvider,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
          loginCount: FieldValue.increment(1),
        };
        if (!existingUser.displayName && tokenName) {
          updates.displayName = tokenName;
        }
        if (tokenPicture && existingUser.photoURL !== tokenPicture) {
          updates.photoURL = tokenPicture;
        }
        await userRef.set(updates, { merge: true });
        userRecordData = {
          ...existingUser,
          ...updates,
          loginCount: (typeof existingUser.loginCount === 'number' ? existingUser.loginCount : 0) + 1,
        };
      }
    } catch (userSyncError) {
      console.warn('Non-fatal warning syncing users/{uid} profile:', userSyncError);
    }

    let profile: any = null;

    if (role === 'student') {
      stage = 'students.get';
      const studentDoc = await adminDb.collection('students').doc(verifiedUid).get();
      if (studentDoc.exists) {
        const data = studentDoc.data() || {};
        const resolvedGender =
          normalizeGenderToken(data.gender) || normalizeGenderToken(userRecordData.gender);
        profile = {
          id: studentDoc.id,
          uid: verifiedUid,
          fullName: data.fullName || userRecordData.displayName || tokenName || 'طالب',
          email: data.email || verifiedEmail,
          role: 'student',
          ...(resolvedGender ? { gender: resolvedGender } : {}),
          photoURL: userRecordData.photoURL || tokenPicture || undefined,
          authProvider: userRecordData.authProvider || authProvider,
          loginCount: userRecordData.loginCount || 1,
          lastLoginAt: userRecordData.lastLoginAt || nowIso,
          studentCode: data.studentCode || '',
          governorate: data.governorate || userRecordData.governorate || '',
          phone: data.phone || userRecordData.phone || '',
          parentPhone: data.parentPhone || '',
          grade: data.grade ?? userRecordData.grade ?? 'السادس الإعدادي العلمي',
          className: userRecordData.className ?? data.className ?? '',
          school: data.school ?? userRecordData.school ?? '',
          section: data.section ?? userRecordData.section ?? '',
          studyGoal: data.studyGoal || userRecordData.studyGoal || '',
          branch: data.branch || userRecordData.branch || 'scientific',
          academicYear: data.academicYear || '',
          groupId: data.groupId || '',
          batchId: data.batchId || '',
          status: data.status || 'active',
          isActive: data.isActive ?? true,
          activatedAt: data.activatedAt?.toDate?.()?.toISOString() || data.activatedAt || undefined,
          createdAt: data.createdAt?.toDate?.()?.toISOString() || userRecordData.createdAt || data.createdAt || nowIso,
          updatedAt: userRecordData.updatedAt || data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt || nowIso,
        };
      } else {
        const resolvedGender = normalizeGenderToken(userRecordData.gender);
        profile = {
          id: verifiedUid,
          uid: verifiedUid,
          fullName: userRecordData.displayName || tokenName || verifiedEmail.split('@')[0] || 'طالب',
          email: verifiedEmail,
          role: 'student',
          ...(resolvedGender ? { gender: resolvedGender } : {}),
          photoURL: userRecordData.photoURL || tokenPicture || undefined,
          authProvider: userRecordData.authProvider || authProvider,
          loginCount: userRecordData.loginCount || 1,
          lastLoginAt: userRecordData.lastLoginAt || nowIso,
          governorate: userRecordData.governorate || '',
          phone: userRecordData.phone || '',
          school: userRecordData.school || '',
          className: userRecordData.className || '',
          grade: userRecordData.grade || '',
          branch: userRecordData.branch || '',
          section: userRecordData.section || '',
          studyGoal: userRecordData.studyGoal || '',
          status: 'pending',
          isActive: false,
          createdAt: userRecordData.createdAt || nowIso,
          updatedAt: userRecordData.updatedAt || nowIso,
        };
      }
    } else {
      // Staff / Admin / Teacher / Editor / Supervisor / Parent profile
      profile = {
        id: verifiedUid,
        uid: verifiedUid,
        fullName: userRecordData.displayName || tokenName || (verifiedEmail ? verifiedEmail.split('@')[0] : 'مستخدم الإدارة'),
        email: verifiedEmail,
        role: role,
        photoURL: userRecordData.photoURL || tokenPicture || undefined,
        authProvider: userRecordData.authProvider || authProvider,
        loginCount: userRecordData.loginCount || 1,
        lastLoginAt: userRecordData.lastLoginAt || nowIso,
        school: userRecordData.school || '',
        className: userRecordData.className || '',
        grade: userRecordData.grade || '',
        studyGoal: userRecordData.studyGoal || '',
        createdAt: userRecordData.createdAt || nowIso,
        updatedAt: userRecordData.updatedAt || nowIso,
      };
    }

    return res.json({
      authenticated: true,
      uid: verifiedUid,
      email: verifiedEmail,
      role,
      profile,
    });
  } catch (error: any) {
    const classified = classifyAuthLookupError(error);
    const diag = getAdminDiagnostics();
    console.error(
      '[AuthMe] authentication lookup failed:',
      JSON.stringify({
        stage,
        classifiedCode: classified.code,
        rawCode: error?.code ?? null,
        errorName: error?.name || 'Error',
        credentialSource: diag.credentialSource,
        projectId: diag.projectId,
        databaseId: diag.databaseId,
        preferRest: diag.preferRest,
      })
    );
    return res.status(classified.status).json({
      code: classified.code,
      error: classified.message,
    });
  }
});

/**
 * GET /api/auth/admin-check
 * Verifies backend role-based access control.
 * Students calling this will receive 403.
 */
authRouter.get(
  '/admin-check',
  authenticateFirebaseUser,
  requireRoles(['super_admin', 'admin']),
  (req: AuthenticatedRequest, res) => {
    return res.json({
      success: true,
      message: 'Admin authorization confirmed',
      uid: req.user.uid,
      role: req.userRole,
    });
  }
);

/**
 * POST /api/auth/activate-code
 * Atomically redeems an unused, non-expired student activation code via Admin SDK transaction
 * and persists the student's complete registration profile across `students`, `users`,
 * `studentStats`, `studentCodes`, and `auditLogs`.
 */
authRouter.post('/activate-code', codeActivationLimiter, authenticateFirebaseUser, async (req: AuthenticatedRequest, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'Database service unavailable', code: 'ADMIN_DB_UNCONFIGURED' });
  }

  const body = req.body || {};
  const rawCode = normalizeCodeToken(body.code);
  const fullNameInput = String(body.fullName || '').trim().slice(0, 120);
  const genderInput = normalizeGenderToken(body.gender);
  const governorateInput = String(body.governorate || '').trim().slice(0, 80);
  const schoolInput = String(body.school || '').trim().slice(0, 200);
  const phoneInput = normalizePhoneToken(body.phone);
  const parentPhoneInput = normalizePhoneToken(body.parentPhone);
  const branchInput = String(body.branch || '').trim().slice(0, 64);
  const gradeInput = String(body.grade || 'السادس الإعدادي العلمي').trim().slice(0, 80);
  const sectionInput = String(body.section || '').trim().slice(0, 64);
  const studyGoalInput = String(body.studyGoal || '').trim().slice(0, 500);
  const academicYearInput = normalizeArabicDigits(body.academicYear || '').trim().slice(0, 40);
  const groupIdInput = String(body.groupId || '').trim().slice(0, 120);

  if (!rawCode || rawCode.length > 64 || !/^[A-Z0-9_-]+$/.test(rawCode)) {
    return res.status(400).json({ error: 'صيغة كود التفعيل غير صالحة' });
  }

  const verifiedUid = req.user.uid;
  const verifiedEmail = req.user.email || '';
  const nowIso = new Date().toISOString();

  try {
    const result = await adminDb.runTransaction(async (tx) => {
      const codeRef = adminDb.collection('studentCodes').doc(rawCode);
      const codeDoc = await tx.get(codeRef);

      if (!codeDoc.exists) {
        return { ok: false as const, status: 404, error: 'كود التفعيل غير موجود في النظام' };
      }

      const codeData = codeDoc.data() || {};
      if (codeData.status !== 'unused') {
        return {
          ok: false as const,
          status: 409,
          error:
            codeData.status === 'revoked' || codeData.status === 'suspended'
              ? 'هذا الكود تم إيقافه من الإدارة ولا يمكن استخدامه.'
              : 'هذا الكود مستخدم مسبقاً أو غير صالح.',
        };
      }

      const expRaw = codeData.expiresAt;
      if (expRaw) {
        const expIso = typeof expRaw === 'string' ? expRaw : expRaw?.toDate?.()?.toISOString?.() || '';
        const expMs = expIso ? new Date(expIso).getTime() : NaN;
        if (!Number.isNaN(expMs) && expMs < Date.now()) {
          return {
            ok: false as const,
            status: 410,
            error: 'انتهت صلاحية كود التفعيل هذا. يرجى مراجعة الإدارة لتجديده.',
          };
        }
      }

      const finalFullName =
        fullNameInput ||
        String(codeData.assignedStudentName || '').trim() ||
        req.user.name ||
        (verifiedEmail ? verifiedEmail.split('@')[0] : 'طالب');
      const finalGender = genderInput || normalizeGenderToken(codeData.gender);
      const finalGovernorate = governorateInput || String(codeData.governorate || '').trim();
      const finalSchool = schoolInput || String(codeData.school || '').trim();
      const finalPhone = phoneInput || normalizePhoneToken(codeData.phone);
      const finalBranch = branchInput || String(codeData.branch || 'scientific').trim();
      const finalAcademicYear = academicYearInput || String(codeData.academicYear || '').trim();
      const finalGroupId = groupIdInput || String(codeData.groupId || '').trim();
      const finalBatchId = String(codeData.batchId || '').trim();

      if (finalFullName.length < 2) {
        return { ok: false as const, status: 400, error: 'يرجى إدخال الاسم الكامل للطالب.' };
      }
      if (!finalGender) {
        return { ok: false as const, status: 400, error: 'يرجى تحديد الجنس (طالب / طالبة) لتخصيص واجهة المنصة.' };
      }
      if (!finalGovernorate) {
        return { ok: false as const, status: 400, error: 'يرجى تحديد المحافظة.' };
      }
      if (!finalSchool) {
        return { ok: false as const, status: 400, error: 'يرجى إدخال اسم المدرسة.' };
      }

      const roleRef = adminDb.collection('userRoles').doc(verifiedUid);
      const studentRef = adminDb.collection('students').doc(verifiedUid);
      const userRef = adminDb.collection('users').doc(verifiedUid);
      const statsRef = adminDb.collection('studentStats').doc(verifiedUid);
      const [roleDoc, studentDoc, userDoc, statsDoc] = await Promise.all([
        tx.get(roleRef),
        tx.get(studentRef),
        tx.get(userRef),
        tx.get(statsRef),
      ]);
      const existingRole = roleDoc.exists ? roleDoc.data()?.role : null;

      if (!roleDoc.exists || existingRole === 'student') {
        tx.set(
          roleRef,
          {
            role: 'student',
            email: verifiedEmail,
            createdAt: roleDoc.exists ? roleDoc.data()?.createdAt || nowIso : nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      const existingStudent = studentDoc.exists ? studentDoc.data() || {} : {};
      const previousCode =
        existingStudent.studentCode && existingStudent.studentCode !== (codeData.code || rawCode)
          ? String(existingStudent.studentCode)
          : '';

      const studentPayload: Record<string, any> = {
        uid: verifiedUid,
        email: verifiedEmail,
        fullName: finalFullName,
        role: 'student',
        gender: finalGender,
        studentCode: codeData.code || rawCode,
        governorate: finalGovernorate,
        school: finalSchool,
        phone: finalPhone,
        ...(parentPhoneInput ? { parentPhone: parentPhoneInput } : {}),
        branch: finalBranch,
        grade: gradeInput,
        className: gradeInput,
        ...(sectionInput ? { section: sectionInput } : {}),
        ...(studyGoalInput ? { studyGoal: studyGoalInput } : {}),
        academicYear: finalAcademicYear,
        ...(finalGroupId ? { groupId: finalGroupId } : {}),
        ...(finalBatchId ? { batchId: finalBatchId } : {}),
        status: 'active',
        isActive: true,
        activatedAt: nowIso,
        createdAt: existingStudent.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (previousCode) {
        studentPayload.previousCodes = FieldValue.arrayUnion(previousCode);
      }

      tx.set(studentRef, studentPayload, { merge: true });

      tx.set(
        userRef,
        {
          uid: verifiedUid,
          email: verifiedEmail.slice(0, 150),
          displayName: finalFullName.slice(0, 120),
          role: existingRole && existingRole !== 'student' ? existingRole : 'student',
          gender: finalGender,
          governorate: finalGovernorate,
          school: finalSchool,
          ...(finalPhone ? { phone: finalPhone } : {}),
          branch: finalBranch,
          grade: gradeInput,
          className: gradeInput,
          ...(sectionInput ? { section: sectionInput } : {}),
          ...(studyGoalInput ? { studyGoal: studyGoalInput } : {}),
          ...(finalGroupId ? { groupId: finalGroupId } : {}),
          createdAt: userDoc.exists ? userDoc.data()?.createdAt || nowIso : nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      if (!statsDoc.exists) {
        tx.set(statsRef, {
          id: verifiedUid,
          studentId: verifiedUid,
          questionsAnswered: 0,
          correctAnswers: 0,
          wrongAnswers: 0,
          successRate: 0,
          timeSpent: 0,
          weakChapters: {},
          weakTopics: {},
          weakDifficulties: { easy: 0, medium: 0, hard: 0, very_hard: 0 },
          currentStreak: 0,
          longestStreak: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      tx.update(codeRef, {
        status: 'used',
        usedBy: verifiedUid,
        studentId: verifiedUid,
        uid: verifiedUid,
        activatedByName: finalFullName,
        ...(verifiedEmail ? { activatedByEmail: verifiedEmail } : {}),
        gender: finalGender,
        governorate: finalGovernorate,
        school: finalSchool,
        ...(finalPhone ? { phone: finalPhone } : {}),
        ...(finalGroupId ? { groupId: finalGroupId } : {}),
        branch: finalBranch,
        activatedAt: nowIso,
        updatedAt: nowIso,
      });

      const auditRef = adminDb.collection('auditLogs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        actorUid: verifiedUid,
        actorRole: existingRole || 'student',
        action: 'ACTIVATE_STUDENT_CODE_WITH_PROFILE',
        targetType: 'studentCode',
        targetId: rawCode,
        metadata: {
          fullName: finalFullName,
          gender: finalGender,
          governorate: finalGovernorate,
          school: finalSchool,
          groupId: finalGroupId || null,
          batchId: finalBatchId || null,
        },
        createdAt: nowIso,
      });

      return {
        ok: true as const,
        code: codeData.code || rawCode,
        academicYear: finalAcademicYear,
        fullName: finalFullName,
        student: studentPayload,
      };
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    // Best-effort Firebase Auth displayName synchronization
    if (adminAuth && result.fullName) {
      adminAuth.updateUser(verifiedUid, { displayName: result.fullName }).catch(() => {});
    }

    return res.json({
      success: true,
      message: 'تم تفعيل حساب الطالب وتسجيل بياناته الكاملة بنجاح',
      studentCode: result.code,
      academicYear: result.academicYear,
      student: result.student,
    });
  } catch (error: any) {
    console.error('Error activating student code:', error);
    return res.status(500).json({ error: 'تعذر إتمام تفعيل الكود وحفظ البيانات حالياً' });
  }
});

/**
 * GET /api/auth/notifications
 * Server-authoritative notification feed for signed-in users (all + direct + authoritative groupId).
 * Avoids Firestore `get()`/`exists()` inside list security rules and missing composite index errors.
 */
authRouter.get('/notifications', authenticateFirebaseUser, async (req: AuthenticatedRequest, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'Database service unavailable', code: 'ADMIN_DB_UNCONFIGURED' });
  }

  try {
    const uid = req.user.uid;
    const studentSnap = await adminDb.collection('students').doc(uid).get();
    const studentData = studentSnap.exists ? studentSnap.data() : null;
    const authoritativeGroupId =
      studentData && typeof studentData.groupId === 'string' && studentData.groupId.trim()
        ? studentData.groupId.trim()
        : null;

    const queries = [
      adminDb.collection('notifications').where('recipientType', '==', 'all').limit(50).get(),
      adminDb.collection('notifications').where('recipientId', '==', uid).limit(50).get(),
      adminDb.collection('notifications').where('userId', '==', uid).limit(50).get(),
      adminDb.collection('notifications').where('studentId', '==', uid).limit(50).get(),
      adminDb.collection('notificationReads').where('userId', '==', uid).get(),
    ];

    if (authoritativeGroupId) {
      queries.push(
        adminDb.collection('notifications').where('groupId', '==', authoritativeGroupId).limit(50).get()
      );
    }

    const snapshots = await Promise.all(queries);
    const readsSnap = snapshots[4];
    const readIds = new Set(readsSnap.docs.map((d) => d.data()?.notificationId).filter(Boolean));

    const notifsMap = new Map<string, any>();
    snapshots.forEach((snap, idx) => {
      if (idx === 4) return;
      snap.docs.forEach((d) => {
        notifsMap.set(d.id, { id: d.id, ...d.data() });
      });
    });

    const toMillis = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts.toMillis === 'function') return ts.toMillis();
      if (typeof ts.seconds === 'number') return ts.seconds * 1000;
      if (typeof ts._seconds === 'number') return ts._seconds * 1000;
      const t = new Date(ts).getTime();
      return Number.isNaN(t) ? 0 : t;
    };

    const serializeDate = (ts: any) => {
      if (!ts) return ts;
      if (typeof ts.toDate === 'function') return ts.toDate().toISOString();
      if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000).toISOString();
      if (typeof ts._seconds === 'number') return new Date(ts._seconds * 1000).toISOString();
      return ts;
    };

    const items = Array.from(notifsMap.values())
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .map((n) => ({
        ...n,
        createdAt: serializeDate(n.createdAt),
        isRead: readIds.has(n.id),
      }));

    return res.json({ notifications: items });
  } catch (error: any) {
    console.error('Error fetching notifications:', error);
    return res.status(500).json({ error: 'تعذر جلب الإشعارات' });
  }
});

/**
 * PATCH /api/auth/me/preferences
 * Persists authenticated user's gender ('male' | 'female') and optional displayName
 * across both `users/{uid}` and `students/{uid}`.
 */
authRouter.patch('/me/preferences', authenticateFirebaseUser, async (req: AuthenticatedRequest, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'Database service unavailable', code: 'ADMIN_DB_UNCONFIGURED' });
  }

  const gender = normalizeGenderToken(req.body?.gender);
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 120) : '';

  if (!gender) {
    return res.status(400).json({ error: 'يرجى تحديد الجنس (male أو female).' });
  }

  const uid = req.user.uid;
  const nowIso = new Date().toISOString();

  try {
    const userRef = adminDb.collection('users').doc(uid);
    const studentRef = adminDb.collection('students').doc(uid);
    const [userSnap, studentSnap] = await Promise.all([userRef.get(), studentRef.get()]);

    const batch = adminDb.batch();

    if (userSnap.exists) {
      batch.set(
        userRef,
        {
          gender,
          ...(fullName ? { displayName: fullName } : {}),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } else {
      batch.set(userRef, {
        uid,
        email: (req.user.email || '').slice(0, 150),
        displayName: (fullName || req.user.name || 'مستخدم').slice(0, 120),
        role: 'student',
        gender,
        loginCount: 1,
        lastLoginAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (studentSnap.exists) {
      batch.set(
        studentRef,
        {
          gender,
          ...(fullName ? { fullName } : {}),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    await batch.commit();
    return res.json({ success: true, gender });
  } catch (err: any) {
    console.error('Error saving user preferences:', err);
    return res.status(500).json({ error: 'تعذر حفظ تفضيلات الحساب.' });
  }
});
