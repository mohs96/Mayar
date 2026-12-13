import express from 'express';
import crypto from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, getAdminInitError } from '../lib/firebaseAdmin';
import { authenticateFirebaseUser as authenticate, requireRoles } from '../middleware/auth';
import { emitDeduplicatedNotification, syncSmartAlertsForChild } from '../lib/smartNotifications';

export const parentRouter = express.Router();
parentRouter.use(express.json());

const MAX_PARENTS_PER_STUDENT = 3;

function generateInviteCode(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

async function assertActiveParentLink(parentId: string, studentId: string, role: string): Promise<boolean> {
  if (!adminDb) return false;
  if (role === 'admin' || role === 'super_admin') return true;
  const linkDoc = await adminDb.collection('parentStudentLinks').doc(`${parentId}_${studentId}`).get();
  return linkDoc.exists && linkDoc.data()?.status === 'active';
}

function toIso(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (typeof val.seconds === 'number') return new Date(val.seconds * 1000).toISOString();
  return '';
}

// 1. Student (or Admin) generates an expiring invite code for parent linking
parentRouter.post('/invites/generate', authenticate, requireRoles(['student', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized. ' + getAdminInitError() });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const targetStudentId = (role === 'admin' || role === 'super_admin') && req.body?.studentId
      ? String(req.body.studentId)
      : uid;

    const studentDoc = await adminDb.collection('students').doc(targetStudentId).get();
    const studentData = studentDoc.exists ? studentDoc.data()! : {};
    const studentName = studentData.fullName || (req as any).user.name || 'الطالب';

    // Check max active parents limit first
    const activeLinksSnap = await adminDb
      .collection('parentStudentLinks')
      .where('studentId', '==', targetStudentId)
      .where('status', '==', 'active')
      .get();

    if (activeLinksSnap.size >= MAX_PARENTS_PER_STUDENT) {
      return res.status(400).json({
        error: `تم بلوغ الحد الأقصى لأولياء الأمور المرتبطين بهذا الحساب (${MAX_PARENTS_PER_STUDENT}). يجب إلغاء ربط حساب أولاً.`,
      });
    }

    // Expire previous active unused invites for cleanliness
    const prevInvitesSnap = await adminDb
      .collection('parentLinkInvites')
      .where('studentId', '==', targetStudentId)
      .where('status', '==', 'active')
      .get();

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const code = generateInviteCode(8);

    const batch = adminDb.batch();
    prevInvitesSnap.docs.forEach((d) => {
      batch.update(d.ref, { status: 'expired', updatedAt: nowIso });
    });

    const inviteRef = adminDb.collection('parentLinkInvites').doc(code);
    const inviteData = {
      id: code,
      code,
      studentId: targetStudentId,
      studentName,
      status: 'active',
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    batch.set(inviteRef, inviteData);
    await batch.commit();

    return res.json({ success: true, invite: inviteData });
  } catch (err: any) {
    console.error('Error generating parent invite:', err);
    return res.status(500).json({ error: err.message });
  }
});

// 2. Student gets their invites + linked/pending parents
parentRouter.get('/invites/student', authenticate, requireRoles(['student', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const targetStudentId = (role === 'admin' || role === 'super_admin') && req.query.studentId
      ? String(req.query.studentId)
      : uid;

    const [invitesSnap, linksSnap] = await Promise.all([
      adminDb.collection('parentLinkInvites').where('studentId', '==', targetStudentId).get(),
      adminDb.collection('parentStudentLinks').where('studentId', '==', targetStudentId).get(),
    ]);

    const nowMs = Date.now();
    const invites = invitesSnap.docs
      .map((d) => d.data())
      .filter((inv) => inv.status === 'active' && new Date(inv.expiresAt).getTime() > nowMs)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const links = linksSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.json({
      invites,
      links,
      maxParentsPerStudent: MAX_PARENTS_PER_STUDENT,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Parent redeems student invite code -> creates pending_student_consent link (MUST be consented by student)
parentRouter.post('/links/redeem-code', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const parentId = (req as any).user.uid;
    const parentEmail = (req as any).user.email || '';
    const parentName = req.body?.parentName || (req as any).user.name || parentEmail.split('@')[0] || 'ولي الأمر';
    const relationship = ['father', 'mother', 'guardian'].includes(req.body?.relationship)
      ? req.body.relationship
      : 'guardian';
    const rawCode = String(req.body?.code || '').trim().toUpperCase();

    if (!rawCode) {
      return res.status(400).json({ error: 'يرجى إدخال رمز الربط الصادر عن حساب الطالب.' });
    }

    const inviteRef = adminDb.collection('parentLinkInvites').doc(rawCode);
    const inviteDoc = await inviteRef.get();

    if (!inviteDoc.exists) {
      return res.status(404).json({ error: 'رمز الربط غير صحيح أو غير موجود.' });
    }

    const invite = inviteDoc.data()!;
    if (invite.status !== 'active') {
      return res.status(400).json({ error: 'تم استخدام رمز الربط هذا مسبقاً أو تم إبطاله.' });
    }

    if (new Date(invite.expiresAt).getTime() <= Date.now()) {
      await inviteRef.update({ status: 'expired', updatedAt: new Date().toISOString() });
      return res.status(400).json({ error: 'انتهت صلاحية رمز الربط. اطلب رمزاً جديداً من الطالب.' });
    }

    const studentId = String(invite.studentId);
    if (studentId === parentId) {
      return res.status(400).json({ error: 'لا يمكن ربط الحساب بنفسه.' });
    }

    const linkId = `${parentId}_${studentId}`;
    const linkRef = adminDb.collection('parentStudentLinks').doc(linkId);
    const existingLinkDoc = await linkRef.get();

    if (existingLinkDoc.exists && existingLinkDoc.data()?.status === 'active') {
      return res.status(400).json({ error: 'هذا الطالب مرتبط بحسابك بالفعل.' });
    }

    // Check max active parents limit
    const activeLinksSnap = await adminDb
      .collection('parentStudentLinks')
      .where('studentId', '==', studentId)
      .where('status', '==', 'active')
      .get();

    if (activeLinksSnap.size >= MAX_PARENTS_PER_STUDENT) {
      return res.status(400).json({
        error: `وصل حساب الطالب للحد الأقصى المسموح به من أولياء الأمور (${MAX_PARENTS_PER_STUDENT}).`,
      });
    }

    const studentDoc = await adminDb.collection('students').doc(studentId).get();
    const studentName = studentDoc.exists ? studentDoc.data()?.fullName : invite.studentName || 'الطالب';
    const nowIso = new Date().toISOString();

    const linkPayload = {
      id: linkId,
      parentId,
      parentName,
      parentEmail,
      studentId,
      studentName,
      relationship,
      status: 'pending_student_consent',
      verificationMethod: 'invite_code_consent',
      inviteCode: rawCode,
      createdAt: existingLinkDoc.exists ? existingLinkDoc.data()?.createdAt || nowIso : nowIso,
      updatedAt: nowIso,
    };

    const batch = adminDb.batch();
    batch.set(linkRef, linkPayload);
    batch.update(inviteRef, { status: 'redeemed', redeemedBy: parentId, updatedAt: nowIso });

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: parentId,
      actorId: parentId,
      actorName: parentName,
      actorRole: (req as any).userRole,
      action: 'PARENT_REDEEM_INVITE_CODE',
      targetType: 'PARENT_LINK',
      targetId: linkId,
      details: { studentId, relationship, inviteCode: rawCode },
      createdAt: nowIso,
      timestamp: nowIso,
    });
    await batch.commit();

    // Notify student so they can explicitly approve or reject consent
    await emitDeduplicatedNotification({
      dedupKey: `parent_consent_req_${linkId}_${rawCode}`,
      recipientType: 'student',
      recipientId: studentId,
      studentId,
      type: 'system',
      category: 'PARENT_CONSENT_REQUEST',
      title: 'طلب موافقة ربط ولي أمر جديد',
      message: `طلب "${parentName}" (${parentEmail}) ربط حسابه لمتابعة أدائك الأكاديمي. يمكنك الموافقة أو الرفض من صفحة حسابي.`,
      actionUrl: '/student/profile',
      priority: 'high',
    });

    return res.json({ success: true, link: linkPayload });
  } catch (err: any) {
    console.error('Error redeeming parent code:', err);
    return res.status(500).json({ error: err.message });
  }
});

// 4. Student approves/rejects/revokes OR Parent revokes their own link OR Admin overrides
parentRouter.post('/links/:linkId/consent', authenticate, requireRoles(['student', 'parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const { linkId } = req.params;
    const { action } = req.body || {};
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;

    if (!['approve', 'reject', 'revoke'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action. Must be approve, reject, or revoke.' });
    }

    const linkRef = adminDb.collection('parentStudentLinks').doc(linkId);
    const linkDoc = await linkRef.get();
    if (!linkDoc.exists) {
      return res.status(404).json({ error: 'طلب الربط غير موجود.' });
    }

    const link = linkDoc.data()!;
    const isAdminUser = role === 'admin' || role === 'super_admin';
    const isLinkedStudent = link.studentId === uid;
    const isLinkedParent = link.parentId === uid;

    // Authorization check
    if (action === 'approve' || action === 'reject') {
      if (!isLinkedStudent && !isAdminUser) {
        return res.status(403).json({ error: 'موافقة الطالب أو الإدارة مطلوبة لاعتماد الربط.' });
      }
    } else if (action === 'revoke') {
      if (!isLinkedStudent && !isLinkedParent && !isAdminUser) {
        return res.status(403).json({ error: 'غير مصرح لك بإلغاء هذا الربط.' });
      }
    }

    const nowIso = new Date().toISOString();

    if (action === 'approve') {
      // Check max active parents limit before approving
      const activeLinksSnap = await adminDb
        .collection('parentStudentLinks')
        .where('studentId', '==', link.studentId)
        .where('status', '==', 'active')
        .get();
      const alreadyActiveCount = activeLinksSnap.docs.filter((d) => d.id !== linkId).length;
      if (alreadyActiveCount >= MAX_PARENTS_PER_STUDENT) {
        return res.status(400).json({
          error: `تجاوز الحد الأقصى لأولياء الأمور (${MAX_PARENTS_PER_STUDENT}). ألغِ ربط حساب آخر أولاً.`,
        });
      }

      await linkRef.update({
        status: 'active',
        studentConsentedAt: nowIso,
        revokedAt: null,
        revokedBy: null,
        updatedAt: nowIso,
      });

      await emitDeduplicatedNotification({
        dedupKey: `parent_link_approved_${linkId}_${nowIso.slice(0, 16)}`,
        recipientType: 'parent',
        recipientId: link.parentId,
        studentId: link.studentId,
        type: 'system',
        category: 'PARENT_LINK_APPROVED',
        title: `تم اعتماد متابعة الطالب ${link.studentName || ''}`,
        message: `وافق الطالب ${link.studentName || ''} على ربط حسابك. يمكنك الآن استعراض التقارير والدرجات من بوابة ولي الأمر.`,
        actionUrl: `/parent?studentId=${link.studentId}`,
        priority: 'normal',
      });
    } else if (action === 'reject') {
      await linkRef.update({
        status: 'rejected',
        updatedAt: nowIso,
      });

      await emitDeduplicatedNotification({
        dedupKey: `parent_link_rejected_${linkId}_${nowIso.slice(0, 16)}`,
        recipientType: 'parent',
        recipientId: link.parentId,
        studentId: link.studentId,
        type: 'system',
        category: 'PARENT_LINK_REJECTED',
        title: 'تم رفض طلب ربط الحساب',
        message: `لم تتم الموافقة على طلب ربط حساب الطالب ${link.studentName || ''}.`,
        priority: 'normal',
      });
    } else if (action === 'revoke') {
      await linkRef.update({
        status: 'revoked',
        revokedAt: nowIso,
        revokedBy: uid,
        updatedAt: nowIso,
      });

      await emitDeduplicatedNotification({
        dedupKey: `parent_link_revoked_${linkId}_${nowIso.slice(0, 16)}`,
        recipientType: 'parent',
        recipientId: link.parentId,
        studentId: link.studentId,
        type: 'system',
        category: 'PARENT_LINK_REVOKED',
        title: 'تم إلغاء ربط حساب الطالب',
        message: `تم فك ارتباط حسابك بمتابعة الطالب ${link.studentName || ''}.`,
        priority: 'high',
      });
    }

    await adminDb.collection('auditLogs').add({
      actorUid: uid,
      actorId: uid,
      actorName: (req as any).user.name || (req as any).user.email || uid,
      actorRole: role,
      action: `PARENT_LINK_${action.toUpperCase()}`,
      targetType: 'PARENT_LINK',
      targetId: linkId,
      details: { studentId: link.studentId, parentId: link.parentId },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    const updatedDoc = await linkRef.get();
    return res.json({ success: true, link: { id: updatedDoc.id, ...updatedDoc.data() } });
  } catch (err: any) {
    console.error('Error updating parent consent:', err);
    return res.status(500).json({ error: err.message });
  }
});

// 5. Parent fetches their linked children & pending requests
parentRouter.get('/children', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const linksSnap = await adminDb.collection('parentStudentLinks').where('parentId', '==', uid).get();

    const activeLinks: any[] = [];
    const pendingLinks: any[] = [];

    for (const d of linksSnap.docs) {
      const data = d.data();
      if (data.status === 'active') {
        const [studentDoc, statsDoc] = await Promise.all([
          adminDb.collection('students').doc(data.studentId).get(),
          adminDb.collection('studentStats').doc(data.studentId).get(),
        ]);
        const sData = studentDoc.exists ? studentDoc.data()! : {};
        let groupName = '';
        if (sData.groupId) {
          const gDoc = await adminDb.collection('studentGroups').doc(sData.groupId).get().catch(() => null);
          groupName = gDoc?.exists ? gDoc.data()?.name || '' : '';
        }

        activeLinks.push({
          linkId: d.id,
          relationship: data.relationship,
          studentConsentedAt: data.studentConsentedAt,
          studentId: data.studentId,
          fullName: sData.fullName || data.studentName || 'الطالب',
          email: sData.email || '',
          schoolName: sData.schoolName || '',
          gradeLevel: sData.gradeLevel || sData.academicYear || '',
          branch: sData.branch || '',
          groupId: sData.groupId || '',
          groupName,
          successRate: statsDoc.exists ? statsDoc.data()?.successRate || 0 : 0,
        });
      } else if (data.status === 'pending_student_consent') {
        pendingLinks.push({ id: d.id, ...data });
      }
    }

    return res.json({ children: activeLinks, pendingRequests: pendingLinks });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 6. Parent gets full real overview for ONE verified linked child
parentRouter.get('/children/:studentId/overview', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const { studentId } = req.params;

    const allowed = await assertActiveParentLink(uid, studentId, role);
    if (!allowed) {
      return res.status(403).json({
        error: 'غير مصرح لك بالوصول لبيانات هذا الطالب. يجب ربط الحساب وموافقة الطالب أولاً.',
      });
    }

    // Background sync of smart overdue/due-soon assignment alerts
    syncSmartAlertsForChild(studentId, uid).catch(() => {});

    const [
      studentDoc,
      statsDoc,
      attemptsSnap,
      submissionsSnap,
      masterySnap,
      mistakesSnap,
      studyPlansSnap,
      textbookProgSnap,
      assignAttemptsSnap,
      assignmentsSnap,
      subjectsSnap,
      chaptersSnap,
      textbooksSnap,
      recsSnap,
    ] = await Promise.all([
      adminDb.collection('students').doc(studentId).get(),
      adminDb.collection('studentStats').doc(studentId).get(),
      adminDb.collection('attempts').where('studentId', '==', studentId).get(),
      adminDb.collection('studentSubmissions').where('studentId', '==', studentId).get(),
      adminDb.collection('studentTopicMastery').where('studentId', '==', studentId).get(),
      adminDb.collection('studentMistakes').where('studentId', '==', studentId).get(),
      adminDb.collection('studyPlans').where('studentId', '==', studentId).get(),
      adminDb.collection('studentTextbookProgress').where('studentId', '==', studentId).get(),
      adminDb.collection('assignmentAttempts').where('studentId', '==', studentId).get(),
      adminDb.collection('assignments').where('status', '==', 'published').get(),
      adminDb.collection('subjects').get(),
      adminDb.collection('chapters').get(),
      adminDb.collection('textbooks').get(),
      adminDb.collection('supervisorRecommendations').where('targetId', '==', studentId).get(),
    ]);

    const student = studentDoc.exists ? { id: studentDoc.id, ...studentDoc.data() } as any : { id: studentId, fullName: 'الطالب' };
    const stats = statsDoc.exists ? statsDoc.data()! : { questionsAnswered: 0, correctAnswers: 0, wrongAnswers: 0, successRate: 0, timeSpent: 0 };

    // Subject & chapter lookups
    const subjectMap = new Map<string, string>();
    subjectsSnap.docs.forEach((d) => {
      const s = d.data();
      subjectMap.set(d.id, s.nameAr || s.title || d.id);
    });
    const chapterMap = new Map<string, { title: string; subjectId: string }>();
    chaptersSnap.docs.forEach((d) => {
      const c = d.data();
      chapterMap.set(d.id, { title: c.title || d.id, subjectId: c.subjectId || '' });
    });

    // Exams enrichment
    const examIds = Array.from(new Set(attemptsSnap.docs.map((d) => d.data().examId).filter(Boolean)));
    const examMap = new Map<string, any>();
    await Promise.all(
      examIds.map(async (exId) => {
        const doc = await adminDb!.collection('exams').doc(exId).get();
        if (doc.exists) examMap.set(exId, doc.data());
      })
    );

    const examResults = attemptsSnap.docs
      .map((d) => {
        const a = d.data();
        const ex = examMap.get(a.examId) || {};
        const subjectId = a.subjectId || ex.subjectId || '';
        return {
          id: d.id,
          examId: a.examId,
          examTitle: ex.title || 'امتحان',
          subjectId,
          subjectName: subjectMap.get(subjectId) || 'الرياضيات',
          status: a.status,
          gradingStatus: a.gradingStatus || 'AUTO_GRADED',
          earnedMarks: Number(a.earnedMarks || 0),
          totalMarks: Number(a.totalMarks || 100),
          percentage: Number(a.percentage || 0),
          passed: Boolean(a.passed),
          submittedAt: toIso(a.submittedAt || a.startedAt),
          teacherNotes: a.teacherNotes || '',
        };
      })
      .filter((a) => a.status === 'submitted' || a.status === 'graded')
      .sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

    // Chronological timeline for chart
    const progressTimeline = [...examResults]
      .reverse()
      .map((r) => ({
        date: r.submittedAt ? r.submittedAt.slice(0, 10) : '',
        label: r.examTitle.slice(0, 18),
        percentage: r.percentage,
        subjectName: r.subjectName,
      }));

    // Paper grading results
    const paperSubmissions = submissionsSnap.docs
      .map((d) => {
        const s = d.data();
        return {
          id: d.id,
          questionId: s.questionId,
          status: s.status,
          teacherGrade: s.teacherGrade ?? null,
          maxGrade: s.maxGrade || 10,
          percentage: s.percentage ?? null,
          teacherFeedback: s.teacherFeedback || '',
          mistakeTags: s.mistakeTags || [],
          gradedByName: s.gradedByName || '',
          submittedAt: toIso(s.submittedAt || s.createdAt),
        };
      })
      .sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

    // Mastery by subject & topic
    const masteryRecords = masterySnap.docs.map((d) => ({ id: d.id, ...d.data() } as any));
    const subjectAgg = new Map<string, { subjectId: string; subjectName: string; totalScore: number; count: number; topics: any[] }>();

    for (const m of masteryRecords) {
      const chInfo = m.chapterId ? chapterMap.get(m.chapterId) : undefined;
      const subId = m.subjectId || chInfo?.subjectId || 'math_default';
      const subName = subjectMap.get(subId) || 'الرياضيات';
      if (!subjectAgg.has(subId)) {
        subjectAgg.set(subId, { subjectId: subId, subjectName: subName, totalScore: 0, count: 0, topics: [] });
      }
      const bucket = subjectAgg.get(subId)!;
      bucket.totalScore += Number(m.masteryScore || 0);
      bucket.count += 1;
      bucket.topics.push(m);
    }

    // If no mastery records yet, still reflect subjects from exams
    if (subjectAgg.size === 0 && examResults.length > 0) {
      for (const ex of examResults) {
        const subId = ex.subjectId || 'math_default';
        if (!subjectAgg.has(subId)) {
          subjectAgg.set(subId, { subjectId: subId, subjectName: ex.subjectName, totalScore: 0, count: 0, topics: [] });
        }
        const bucket = subjectAgg.get(subId)!;
        bucket.totalScore += ex.percentage;
        bucket.count += 1;
      }
    }

    const subjectLevels = Array.from(subjectAgg.values()).map((b) => ({
      subjectId: b.subjectId,
      subjectName: b.subjectName,
      averageMastery: b.count > 0 ? Math.round(b.totalScore / b.count) : 0,
      topicsCount: b.topics.length,
    }));

    const strengths = masteryRecords
      .filter((m) => Number(m.masteryScore || 0) >= 75 || m.status === 'MASTERED')
      .sort((a, b) => Number(b.masteryScore || 0) - Number(a.masteryScore || 0))
      .slice(0, 8);

    const weaknesses = masteryRecords
      .filter((m) => Number(m.masteryScore || 0) < 60 || m.status === 'WEAK' || m.status === 'CRITICAL')
      .sort((a, b) => Number(a.masteryScore || 0) - Number(b.masteryScore || 0))
      .slice(0, 8);

    // Mistakes analysis
    const mistakesRaw = mistakesSnap.docs.map((d) => ({ id: d.id, ...d.data() } as any));
    const unresolvedMistakes = mistakesRaw
      .filter((m) => !m.resolved)
      .sort((a, b) => new Date(b.lastAttemptedAt || b.createdAt || 0).getTime() - new Date(a.lastAttemptedAt || a.createdAt || 0).getTime());

    // Aggregate recurring mistake categories & topics
    const mistakeTopicCounts = new Map<string, { topic: string; count: number; categories: string[] }>();
    for (const m of unresolvedMistakes) {
      const t = m.topic || m.topicId || 'موضوع عام';
      if (!mistakeTopicCounts.has(t)) {
        mistakeTopicCounts.set(t, { topic: t, count: 0, categories: [] });
      }
      const rec = mistakeTopicCounts.get(t)!;
      rec.count += Number(m.attemptCount || 1);
      if (m.mistakeCategory && !rec.categories.includes(m.mistakeCategory)) {
        rec.categories.push(m.mistakeCategory);
      }
    }
    const recurringMistakeTopics = Array.from(mistakeTopicCounts.values()).sort((a, b) => b.count - a.count);

    // Study plan
    const studyPlans = studyPlansSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    const activeStudyPlan = studyPlans[0] || null;

    // Digital Textbook Reading Progress
    const textbookMap = new Map<string, any>();
    textbooksSnap.docs.forEach((d) => textbookMap.set(d.id, { id: d.id, ...d.data() }));
    const textbookProgress = textbookProgSnap.docs.map((d) => {
      const p = d.data();
      const book = textbookMap.get(p.textbookId) || {};
      const totalPages = Number(p.totalPages || book.totalPages || 0);
      const lastPage = Number(p.lastReadPage || 1);
      const progressPercent = Number(
        p.progressPercent ?? (totalPages > 0 ? Math.min(100, Math.round((lastPage / totalPages) * 100)) : 0)
      );
      return {
        id: d.id,
        textbookId: p.textbookId,
        bookTitle: book.title || p.textbookTitle || 'كتاب مدرسي رقمي',
        subjectName: subjectMap.get(book.subjectId || '') || 'الرياضيات',
        lastReadPage: lastPage,
        totalPages,
        progressPercent,
        completedPagesCount: Array.isArray(p.completedPages) ? p.completedPages.length : 0,
        lastReadAt: toIso(p.lastReadAt || p.updatedAt),
      };
    });

    // Assignments Status
    const assignAttemptByAssignId = new Map<string, any>();
    assignAttemptsSnap.docs.forEach((d) => {
      const aa = d.data();
      assignAttemptByAssignId.set(aa.assignmentId, { id: d.id, ...aa });
    });
    const studentGroupId = student.groupId || '';
    const nowMs = Date.now();
    const assignments = assignmentsSnap.docs
      .filter((d) => {
        const a = d.data();
        return !a.groupId || !studentGroupId || a.groupId === studentGroupId;
      })
      .map((d) => {
        const a = d.data();
        const att = assignAttemptByAssignId.get(d.id);
        const dueMs = a.dueDate ? new Date(a.dueDate).getTime() : null;
        let computedStatus: 'completed' | 'pending' | 'overdue' = 'pending';
        if (att && (att.status === 'submitted' || att.status === 'graded')) {
          computedStatus = 'completed';
        } else if (dueMs && dueMs < nowMs) {
          computedStatus = 'overdue';
        }
        return {
          id: d.id,
          title: a.title,
          dueDate: toIso(a.dueDate),
          totalMarks: a.totalMarks || 100,
          computedStatus,
          earnedMarks: att?.earnedMarks ?? null,
          percentage: att?.percentage ?? null,
          submittedAt: toIso(att?.submittedAt),
        };
      })
      .sort((a, b) => new Date(b.dueDate || 0).getTime() - new Date(a.dueDate || 0).getTime());

    const avgExamScore =
      examResults.length > 0
        ? Math.round(examResults.reduce((acc, r) => acc + r.percentage, 0) / examResults.length)
        : 0;

    return res.json({
      student: {
        id: student.id,
        fullName: student.fullName || 'الطالب',
        email: student.email || '',
        schoolName: student.schoolName || '',
        gradeLevel: student.gradeLevel || student.academicYear || '',
        branch: student.branch || '',
        groupId: student.groupId || '',
      },
      summary: {
        averageExamScore: avgExamScore,
        examsCompletedCount: examResults.length,
        successRate: stats.successRate || avgExamScore,
        unresolvedMistakesCount: unresolvedMistakes.length,
        assignmentsCompletedCount: assignments.filter((a) => a.computedStatus === 'completed').length,
        assignmentsOverdueCount: assignments.filter((a) => a.computedStatus === 'overdue').length,
        textbooksActiveCount: textbookProgress.length,
        averageTextbookProgress:
          textbookProgress.length > 0
            ? Math.round(textbookProgress.reduce((s, t) => s + t.progressPercent, 0) / textbookProgress.length)
            : 0,
      },
      examResults,
      paperSubmissions,
      progressTimeline,
      subjectLevels,
      topicMastery: masteryRecords,
      strengths,
      weaknesses,
      unresolvedMistakes: unresolvedMistakes.slice(0, 15),
      recurringMistakeTopics,
      activeStudyPlan,
      textbookProgress,
      assignments,
      supervisorRecommendations: recsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (err: any) {
    console.error('Error building parent child overview:', err);
    return res.status(500).json({ error: err.message });
  }
});

// 7. Weekly / Monthly Report Data
parentRouter.get('/children/:studentId/report', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const { studentId } = req.params;
    const period = req.query.period === 'monthly' ? 'monthly' : 'weekly';

    const allowed = await assertActiveParentLink(uid, studentId, role);
    if (!allowed) {
      return res.status(403).json({ error: 'غير مصرح لك بالوصول لتقارير هذا الطالب.' });
    }

    const days = period === 'monthly' ? 30 : 7;
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    const prevCutoffMs = Date.now() - days * 2 * 24 * 60 * 60 * 1000;

    const [studentDoc, attemptsSnap, masterySnap, mistakesSnap, assignAttemptsSnap, textbookProgSnap] = await Promise.all([
      adminDb.collection('students').doc(studentId).get(),
      adminDb.collection('attempts').where('studentId', '==', studentId).get(),
      adminDb.collection('studentTopicMastery').where('studentId', '==', studentId).get(),
      adminDb.collection('studentMistakes').where('studentId', '==', studentId).get(),
      adminDb.collection('assignmentAttempts').where('studentId', '==', studentId).get(),
      adminDb.collection('studentTextbookProgress').where('studentId', '==', studentId).get(),
    ]);

    const sData = studentDoc.exists ? studentDoc.data()! : {};
    const allSubmitted = attemptsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((a) => a.status === 'submitted' || a.status === 'graded');

    const periodAttempts = allSubmitted.filter((a) => new Date(a.submittedAt || a.startedAt || 0).getTime() >= cutoffMs);
    const priorAttempts = allSubmitted.filter((a) => {
      const ms = new Date(a.submittedAt || a.startedAt || 0).getTime();
      return ms >= prevCutoffMs && ms < cutoffMs;
    });

    const periodAvg = periodAttempts.length > 0
      ? Math.round(periodAttempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / periodAttempts.length)
      : null;
    const priorAvg = priorAttempts.length > 0
      ? Math.round(priorAttempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / priorAttempts.length)
      : null;

    const periodAssignments = assignAttemptsSnap.docs
      .map((d) => d.data())
      .filter((a) => (a.status === 'submitted' || a.status === 'graded') && new Date(a.submittedAt || 0).getTime() >= cutoffMs);

    const unresolvedMistakes = mistakesSnap.docs.map((d) => d.data()).filter((m) => !m.resolved);
    const mastery = masterySnap.docs.map((d) => d.data());
    const weakTopics = mastery.filter((m) => Number(m.masteryScore || 0) < 60).map((m) => m.topicName || m.topicId);
    const strongTopics = mastery.filter((m) => Number(m.masteryScore || 0) >= 75).map((m) => m.topicName || m.topicId);

    const avgReading = textbookProgSnap.size > 0
      ? Math.round(textbookProgSnap.docs.reduce((s, d) => s + Number(d.data().progressPercent || 0), 0) / textbookProgSnap.size)
      : 0;

    return res.json({
      period,
      periodLabel: period === 'monthly' ? 'التقرير الشهري (آخر 30 يوماً)' : 'التقرير الأسبوعي (آخر 7 أيام)',
      generatedAt: new Date().toISOString(),
      student: {
        id: studentId,
        fullName: sData.fullName || 'الطالب',
        gradeLevel: sData.gradeLevel || sData.academicYear || '',
        schoolName: sData.schoolName || '',
      },
      metrics: {
        examsTaken: periodAttempts.length,
        averageScore: periodAvg,
        previousPeriodScore: priorAvg,
        scoreDelta: periodAvg !== null && priorAvg !== null ? periodAvg - priorAvg : null,
        assignmentsCompleted: periodAssignments.length,
        unresolvedMistakesCount: unresolvedMistakes.length,
        averageTextbookProgress: avgReading,
      },
      strongTopics,
      weakTopics,
      recentExams: periodAttempts.slice(0, 10).map((a) => ({
        id: a.id,
        examId: a.examId,
        percentage: a.percentage,
        earnedMarks: a.earnedMarks,
        totalMarks: a.totalMarks,
        passed: a.passed,
        submittedAt: toIso(a.submittedAt || a.startedAt),
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Parent Notifications
parentRouter.get('/notifications', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const [notifSnap, readsSnap] = await Promise.all([
      adminDb.collection('notifications').where('recipientId', '==', uid).get(),
      adminDb.collection('notificationReads').where('userId', '==', uid).get(),
    ]);

    const readSet = new Set(readsSnap.docs.map((d) => d.data().notificationId));

    const notifications = notifSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          createdAtIso: data.createdAtIso || toIso(data.createdAt),
          isRead: readSet.has(d.id) || data.read === true,
        };
      })
      .sort((a, b) => new Date(b.createdAtIso || 0).getTime() - new Date(a.createdAtIso || 0).getTime());

    return res.json({ notifications });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

parentRouter.post('/notifications/:id/read', authenticate, requireRoles(['parent', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const notifId = req.params.id;
    const readId = `${uid}_${notifId}`;
    await adminDb.collection('notificationReads').doc(readId).set({
      userId: uid,
      notificationId: notifId,
      readAt: Timestamp.now(),
    });
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 9. Admin endpoints for managing/verifying parent-student links
parentRouter.get('/admin/links', authenticate, requireRoles(['admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const snap = await adminDb.collection('parentStudentLinks').get();
    const links = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
    return res.json({ links });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

parentRouter.post('/admin/links', authenticate, requireRoles(['admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const { parentId, studentId, relationship = 'guardian', status = 'active' } = req.body || {};
    if (!parentId || !studentId) {
      return res.status(400).json({ error: 'parentId and studentId are required.' });
    }

    if (status === 'active') {
      const activeSnap = await adminDb
        .collection('parentStudentLinks')
        .where('studentId', '==', studentId)
        .where('status', '==', 'active')
        .get();
      const othersCount = activeSnap.docs.filter((d) => d.id !== `${parentId}_${studentId}`).length;
      if (othersCount >= MAX_PARENTS_PER_STUDENT) {
        return res.status(400).json({ error: `Max ${MAX_PARENTS_PER_STUDENT} active parents per student exceeded.` });
      }
    }

    const [parentRoleDoc, studentDoc] = await Promise.all([
      adminDb.collection('userRoles').doc(parentId).get(),
      adminDb.collection('students').doc(studentId).get(),
    ]);

    const nowIso = new Date().toISOString();
    const linkId = `${parentId}_${studentId}`;
    const payload = {
      id: linkId,
      parentId,
      parentName: parentRoleDoc.exists ? parentRoleDoc.data()?.name || parentRoleDoc.data()?.email : parentId,
      parentEmail: parentRoleDoc.exists ? parentRoleDoc.data()?.email || '' : '',
      studentId,
      studentName: studentDoc.exists ? studentDoc.data()?.fullName : studentId,
      relationship,
      status,
      verificationMethod: 'admin_verified',
      studentConsentedAt: status === 'active' ? nowIso : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await adminDb.collection('parentStudentLinks').doc(linkId).set(payload, { merge: true });
    return res.json({ success: true, link: payload });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});
