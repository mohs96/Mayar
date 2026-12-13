import express from 'express';
import { adminDb, getAdminInitError } from '../lib/firebaseAdmin';
import { authenticateFirebaseUser as authenticate, requireRoles } from '../middleware/auth';
import { emitDeduplicatedNotification, getActiveParentIds } from '../lib/smartNotifications';

export const supervisorRouter = express.Router();
supervisorRouter.use(express.json());

interface ResolvedScope {
  hasAssignedScope: boolean;
  scopeMode: 'all' | 'scoped';
  allowedSchools: string[];
  allowedGroupIds: string[];
  allowedGradeIds: string[];
  allowedBranches: string[];
  allowedSubjectIds: string[];
  allowedTeacherIds: string[];
}

function normStr(v: any): string {
  return String(v || '').trim().toLowerCase();
}

async function loadSupervisorScope(uid: string, role: string): Promise<ResolvedScope> {
  if (role === 'admin' || role === 'super_admin') {
    return {
      hasAssignedScope: true,
      scopeMode: 'all',
      allowedSchools: [],
      allowedGroupIds: [],
      allowedGradeIds: [],
      allowedBranches: [],
      allowedSubjectIds: [],
      allowedTeacherIds: [],
    };
  }

  if (!adminDb) {
    return {
      hasAssignedScope: false,
      scopeMode: 'scoped',
      allowedSchools: [],
      allowedGroupIds: [],
      allowedGradeIds: [],
      allowedBranches: [],
      allowedSubjectIds: [],
      allowedTeacherIds: [],
    };
  }

  const scopeDoc = await adminDb.collection('supervisorScopes').doc(uid).get();
  if (!scopeDoc.exists) {
    return {
      hasAssignedScope: false,
      scopeMode: 'scoped',
      allowedSchools: [],
      allowedGroupIds: [],
      allowedGradeIds: [],
      allowedBranches: [],
      allowedSubjectIds: [],
      allowedTeacherIds: [],
    };
  }

  const data = scopeDoc.data()!;
  return {
    hasAssignedScope: true,
    scopeMode: data.scopeMode === 'all' ? 'all' : 'scoped',
    allowedSchools: Array.isArray(data.allowedSchools) ? data.allowedSchools : [],
    allowedGroupIds: Array.isArray(data.allowedGroupIds) ? data.allowedGroupIds : [],
    allowedGradeIds: Array.isArray(data.allowedGradeIds) ? data.allowedGradeIds : [],
    allowedBranches: Array.isArray(data.allowedBranches) ? data.allowedBranches : [],
    allowedSubjectIds: Array.isArray(data.allowedSubjectIds) ? data.allowedSubjectIds : [],
    allowedTeacherIds: Array.isArray(data.allowedTeacherIds) ? data.allowedTeacherIds : [],
  };
}

function isStudentInScope(student: any, scope: ResolvedScope): boolean {
  if (!scope.hasAssignedScope) return false;
  if (scope.scopeMode === 'all') return true;

  const hasAnyCriterion =
    scope.allowedSchools.length > 0 ||
    scope.allowedGroupIds.length > 0 ||
    scope.allowedGradeIds.length > 0 ||
    scope.allowedBranches.length > 0;

  if (!hasAnyCriterion) return false;

  if (scope.allowedSchools.length > 0) {
    const sSchool = normStr(student.schoolName);
    if (!scope.allowedSchools.some((sc) => normStr(sc) === sSchool)) return false;
  }
  if (scope.allowedGroupIds.length > 0) {
    if (!scope.allowedGroupIds.includes(String(student.groupId || ''))) return false;
  }
  if (scope.allowedGradeIds.length > 0) {
    const gVals = [student.gradeId, student.gradeLevel, student.academicYear].map(normStr).filter(Boolean);
    if (!scope.allowedGradeIds.some((g) => gVals.includes(normStr(g)))) return false;
  }
  if (scope.allowedBranches.length > 0) {
    const bVals = [student.branchId, student.branch].map(normStr).filter(Boolean);
    if (!scope.allowedBranches.some((b) => bVals.includes(normStr(b)))) return false;
  }

  return true;
}

function isTeacherInScope(teacherId: string, scope: ResolvedScope): boolean {
  if (!scope.hasAssignedScope) return false;
  if (scope.scopeMode === 'all') return true;
  if (scope.allowedTeacherIds.length === 0) return true; // if not restricted by teacherIds, governed by student/subject scope
  return scope.allowedTeacherIds.includes(teacherId);
}

function isSubjectInScope(subjectId: string, scope: ResolvedScope): boolean {
  if (!scope.hasAssignedScope) return false;
  if (scope.scopeMode === 'all') return true;
  if (scope.allowedSubjectIds.length === 0) return true;
  return !subjectId || scope.allowedSubjectIds.includes(subjectId);
}

function toIso(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (typeof val.seconds === 'number') return new Date(val.seconds * 1000).toISOString();
  return '';
}

// 1. Get supervisor's assigned scope
supervisorRouter.get('/scope', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    return res.json({ scope });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Admin: List supervisors + their scopes + assignable metadata
supervisorRouter.get('/admin/supervisors', authenticate, requireRoles(['admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const [rolesSnap, scopesSnap, groupsSnap, studentsSnap, subjectsSnap] = await Promise.all([
      adminDb.collection('userRoles').get(),
      adminDb.collection('supervisorScopes').get(),
      adminDb.collection('studentGroups').get(),
      adminDb.collection('students').get(),
      adminDb.collection('subjects').get(),
    ]);

    const scopeMap = new Map<string, any>();
    scopesSnap.docs.forEach((d) => scopeMap.set(d.id, { id: d.id, ...d.data() }));

    const supervisors = rolesSnap.docs
      .filter((d) => d.data().role === 'supervisor')
      .map((d) => ({
        uid: d.id,
        email: d.data().email || '',
        name: d.data().name || d.data().email || d.id,
        scope: scopeMap.get(d.id) || null,
      }));

    const teachers = rolesSnap.docs
      .filter((d) => d.data().role === 'teacher')
      .map((d) => ({
        uid: d.id,
        email: d.data().email || '',
        name: d.data().name || d.data().email || d.id,
      }));

    const schools = Array.from(
      new Set(studentsSnap.docs.map((d) => String(d.data().schoolName || '').trim()).filter(Boolean))
    );
    const grades = Array.from(
      new Set(studentsSnap.docs.map((d) => String(d.data().gradeLevel || d.data().academicYear || '').trim()).filter(Boolean))
    );
    const groups = groupsSnap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
    const subjects = subjectsSnap.docs.map((d) => ({ id: d.id, name: d.data().nameAr || d.data().title || d.id }));

    return res.json({
      supervisors,
      options: { schools, grades, groups, subjects, teachers },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Admin: Assign / Update supervisor scope
supervisorRouter.put('/admin/scopes/:supervisorId', authenticate, requireRoles(['admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const { supervisorId } = req.params;
    const adminUid = (req as any).user.uid;
    const adminName = (req as any).user.name || (req as any).user.email || 'Admin';
    const body = req.body || {};

    const roleDoc = await adminDb.collection('userRoles').doc(supervisorId).get();
    const supervisorName = roleDoc.exists ? roleDoc.data()?.name || roleDoc.data()?.email : supervisorId;
    const supervisorEmail = roleDoc.exists ? roleDoc.data()?.email || '' : '';

    const nowIso = new Date().toISOString();
    const scopeDocData = {
      id: supervisorId,
      supervisorId,
      supervisorName,
      supervisorEmail,
      scopeMode: body.scopeMode === 'all' ? 'all' : 'scoped',
      allowedSchools: Array.isArray(body.allowedSchools) ? body.allowedSchools.filter(Boolean) : [],
      allowedGroupIds: Array.isArray(body.allowedGroupIds) ? body.allowedGroupIds.filter(Boolean) : [],
      allowedGradeIds: Array.isArray(body.allowedGradeIds) ? body.allowedGradeIds.filter(Boolean) : [],
      allowedBranches: Array.isArray(body.allowedBranches) ? body.allowedBranches.filter(Boolean) : [],
      allowedSubjectIds: Array.isArray(body.allowedSubjectIds) ? body.allowedSubjectIds.filter(Boolean) : [],
      allowedTeacherIds: Array.isArray(body.allowedTeacherIds) ? body.allowedTeacherIds.filter(Boolean) : [],
      assignedBy: adminUid,
      assignedByName: adminName,
      createdAt: body.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const batch = adminDb.batch();
    batch.set(adminDb.collection('supervisorScopes').doc(supervisorId), scopeDocData, { merge: true });
    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: adminUid,
      actorId: adminUid,
      actorName: adminName,
      actorRole: (req as any).userRole,
      action: 'UPDATE_SUPERVISOR_SCOPE',
      targetType: 'SUPERVISOR_SCOPE',
      targetId: supervisorId,
      details: { scopeMode: scopeDocData.scopeMode, groups: scopeDocData.allowedGroupIds, schools: scopeDocData.allowedSchools },
      createdAt: nowIso,
      timestamp: nowIso,
    });
    await batch.commit();

    return res.json({ success: true, scope: scopeDocData });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 4. Overview KPIs + Pass/Mastery Analytics + Audit Trail (Scoped)
supervisorRouter.get('/overview', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);

    if (!scope.hasAssignedScope) {
      return res.json({
        scope,
        kpis: {
          totalStudents: 0,
          activeGroups: 0,
          totalExamsTaken: 0,
          averageScore: 0,
          passRate: 0,
          averageMastery: 0,
          pendingReviews: 0,
          unresolvedErrors: 0,
        },
        scoreDistribution: [],
        masteryBreakdown: [],
        groupPerformance: [],
        auditLogs: [],
      });
    }

    const [studentsSnap, groupsSnap, attemptsSnap, masterySnap, reviewsSnap, auditsSnap] = await Promise.all([
      adminDb.collection('students').get(),
      adminDb.collection('studentGroups').get(),
      adminDb.collection('attempts').get(),
      adminDb.collection('studentTopicMastery').get(),
      adminDb.collection('supervisorReviews').get(),
      adminDb.collection('auditLogs').get(),
    ]);

    const scopedStudents = studentsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((s) => isStudentInScope(s, scope));
    const scopedStudentIds = new Set(scopedStudents.map((s) => s.id));

    const scopedGroupIds = new Set(scopedStudents.map((s) => s.groupId).filter(Boolean));
    scope.allowedGroupIds.forEach((g) => scopedGroupIds.add(g));

    const scopedAttempts = attemptsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((a) => scopedStudentIds.has(a.studentId) && (a.status === 'submitted' || a.status === 'graded'));

    const averageScore = scopedAttempts.length > 0
      ? Math.round(scopedAttempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / scopedAttempts.length)
      : 0;
    const passedCount = scopedAttempts.filter((a) => Boolean(a.passed)).length;
    const passRate = scopedAttempts.length > 0 ? Math.round((passedCount / scopedAttempts.length) * 100) : 0;

    const scopedMastery = masterySnap.docs
      .map((d) => d.data() as any)
      .filter((m) => scopedStudentIds.has(m.studentId));
    const averageMastery = scopedMastery.length > 0
      ? Math.round(scopedMastery.reduce((sum, m) => sum + Number(m.masteryScore || 0), 0) / scopedMastery.length)
      : 0;

    // Score distribution histogram
    const buckets = [
      { range: '0-49%', count: 0 },
      { range: '50-69%', count: 0 },
      { range: '70-84%', count: 0 },
      { range: '85-100%', count: 0 },
    ];
    for (const a of scopedAttempts) {
      const p = Number(a.percentage || 0);
      if (p < 50) buckets[0].count++;
      else if (p < 70) buckets[1].count++;
      else if (p < 85) buckets[2].count++;
      else buckets[3].count++;
    }

    // Mastery breakdown
    const masteryCounts = { MASTERED: 0, DEVELOPING: 0, WEAK: 0, CRITICAL: 0 };
    for (const m of scopedMastery) {
      const st = m.status as keyof typeof masteryCounts;
      if (st in masteryCounts) masteryCounts[st]++;
    }
    const masteryBreakdown = [
      { status: 'MASTERED', label: 'متقن', count: masteryCounts.MASTERED },
      { status: 'DEVELOPING', label: 'قيد التطور', count: masteryCounts.DEVELOPING },
      { status: 'WEAK', label: 'ضعيف', count: masteryCounts.WEAK },
      { status: 'CRITICAL', label: 'حرج', count: masteryCounts.CRITICAL },
    ];

    // Group performance
    const groupMap = new Map<string, string>();
    groupsSnap.docs.forEach((d) => groupMap.set(d.id, d.data().name || d.id));
    const studentGroupById = new Map<string, string>();
    scopedStudents.forEach((s) => studentGroupById.set(s.id, s.groupId || 'ungrouped'));

    const groupStatsMap = new Map<string, { groupId: string; groupName: string; scores: number[]; passed: number }>();
    for (const a of scopedAttempts) {
      const gId = studentGroupById.get(a.studentId) || 'ungrouped';
      const gName = groupMap.get(gId) || (gId === 'ungrouped' ? 'غير مصنف بمجموعة' : gId);
      if (!groupStatsMap.has(gId)) {
        groupStatsMap.set(gId, { groupId: gId, groupName: gName, scores: [], passed: 0 });
      }
      const bucket = groupStatsMap.get(gId)!;
      bucket.scores.push(Number(a.percentage || 0));
      if (a.passed) bucket.passed++;
    }
    const groupPerformance = Array.from(groupStatsMap.values()).map((g) => ({
      groupId: g.groupId,
      groupName: g.groupName,
      attemptsCount: g.scores.length,
      averageScore: g.scores.length > 0 ? Math.round(g.scores.reduce((a, b) => a + b, 0) / g.scores.length) : 0,
      passRate: g.scores.length > 0 ? Math.round((g.passed / g.scores.length) * 100) : 0,
    }));

    const reviews = reviewsSnap.docs.map((d) => d.data());
    const pendingReviews = reviews.filter((r) => r.decision === 'needs_revision').length;
    const unresolvedErrors = reviews.filter((r) => r.decision === 'error_reported' && !r.resolved).length;

    const auditLogs = auditsSnap.docs
      .map((d) => {
        const l = d.data();
        return {
          id: d.id,
          actorName: l.actorName || l.actorUid || '',
          actorRole: l.actorRole || '',
          action: l.action || '',
          targetType: l.targetType || '',
          targetId: l.targetId || '',
          details: l.details || {},
          createdAt: toIso(l.createdAt || l.timestamp),
        };
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, 40);

    return res.json({
      scope,
      kpis: {
        totalStudents: scopedStudents.length,
        activeGroups: scopedGroupIds.size,
        totalExamsTaken: scopedAttempts.length,
        averageScore,
        passRate,
        averageMastery,
        pendingReviews,
        unresolvedErrors,
      },
      scoreDistribution: buckets,
      masteryBreakdown,
      groupPerformance,
      auditLogs,
    });
  } catch (err: any) {
    console.error('Supervisor overview error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// 5. Students & Groups within Scope
supervisorRouter.get('/students-groups', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) return res.json({ scope, groups: [], students: [] });

    const [studentsSnap, groupsSnap, attemptsSnap, masterySnap, mistakesSnap] = await Promise.all([
      adminDb.collection('students').get(),
      adminDb.collection('studentGroups').get(),
      adminDb.collection('attempts').get(),
      adminDb.collection('studentTopicMastery').get(),
      adminDb.collection('studentMistakes').get(),
    ]);

    const groupMap = new Map<string, any>();
    groupsSnap.docs.forEach((d) => groupMap.set(d.id, { id: d.id, ...d.data() }));

    const scopedStudents = studentsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((s) => isStudentInScope(s, scope));
    const scopedIds = new Set(scopedStudents.map((s) => s.id));

    const scoresByStudent = new Map<string, number[]>();
    attemptsSnap.docs.forEach((d) => {
      const a = d.data();
      if (scopedIds.has(a.studentId) && (a.status === 'submitted' || a.status === 'graded')) {
        if (!scoresByStudent.has(a.studentId)) scoresByStudent.set(a.studentId, []);
        scoresByStudent.get(a.studentId)!.push(Number(a.percentage || 0));
      }
    });

    const masteryByStudent = new Map<string, number[]>();
    masterySnap.docs.forEach((d) => {
      const m = d.data();
      if (scopedIds.has(m.studentId)) {
        if (!masteryByStudent.has(m.studentId)) masteryByStudent.set(m.studentId, []);
        masteryByStudent.get(m.studentId)!.push(Number(m.masteryScore || 0));
      }
    });

    const mistakesCountByStudent = new Map<string, number>();
    mistakesSnap.docs.forEach((d) => {
      const m = d.data();
      if (scopedIds.has(m.studentId) && !m.resolved) {
        mistakesCountByStudent.set(m.studentId, (mistakesCountByStudent.get(m.studentId) || 0) + 1);
      }
    });

    const students = scopedStudents.map((s) => {
      const sc = scoresByStudent.get(s.id) || [];
      const ms = masteryByStudent.get(s.id) || [];
      return {
        id: s.id,
        fullName: s.fullName || 'طالب',
        email: s.email || '',
        schoolName: s.schoolName || '',
        gradeLevel: s.gradeLevel || s.academicYear || '',
        branch: s.branch || '',
        groupId: s.groupId || '',
        groupName: groupMap.get(s.groupId || '')?.name || '',
        examsCount: sc.length,
        averageScore: sc.length > 0 ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : 0,
        averageMastery: ms.length > 0 ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0,
        unresolvedMistakesCount: mistakesCountByStudent.get(s.id) || 0,
      };
    });

    // Groups summary within scope
    const groupAgg = new Map<string, { id: string; name: string; studentCount: number; scoreSum: number; masterySum: number }>();
    for (const s of students) {
      const gId = s.groupId || 'ungrouped';
      const gName = s.groupName || (gId === 'ungrouped' ? 'دون مجموعة' : gId);
      if (!groupAgg.has(gId)) {
        groupAgg.set(gId, { id: gId, name: gName, studentCount: 0, scoreSum: 0, masterySum: 0 });
      }
      const g = groupAgg.get(gId)!;
      g.studentCount++;
      g.scoreSum += s.averageScore;
      g.masterySum += s.averageMastery;
    }

    const groups = Array.from(groupAgg.values()).map((g) => ({
      id: g.id,
      name: g.name,
      studentCount: g.studentCount,
      averageScore: g.studentCount > 0 ? Math.round(g.scoreSum / g.studentCount) : 0,
      averageMastery: g.studentCount > 0 ? Math.round(g.masterySum / g.studentCount) : 0,
    }));

    return res.json({ scope, groups, students });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 6. Single Student Detail (Enforces strict 403 if student is OUT of scope!)
supervisorRouter.get('/students/:studentId', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const { studentId } = req.params;
    const scope = await loadSupervisorScope(uid, role);

    const studentDoc = await adminDb.collection('students').doc(studentId).get();
    if (!studentDoc.exists) return res.status(404).json({ error: 'الطالب غير موجود.' });
    const student = { id: studentDoc.id, ...studentDoc.data() } as any;

    if (!isStudentInScope(student, scope)) {
      return res.status(403).json({
        error: 'هذا الطالب خارج نطاق الصلاحيات الإشرافية المخصصة لحسابك.',
      });
    }

    const [attemptsSnap, masterySnap, mistakesSnap] = await Promise.all([
      adminDb.collection('attempts').where('studentId', '==', studentId).get(),
      adminDb.collection('studentTopicMastery').where('studentId', '==', studentId).get(),
      adminDb.collection('studentMistakes').where('studentId', '==', studentId).get(),
    ]);

    return res.json({
      student,
      attempts: attemptsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      mastery: masterySnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      mistakes: mistakesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. Question Quality Psychometrics Analysis (Real studentAnswers + questionBank)
supervisorRouter.get('/question-quality', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) return res.json({ questions: [] });

    const [qSnap, ansSnap, qaSnap] = await Promise.all([
      adminDb.collection('questionBank').get(),
      adminDb.collection('studentAnswers').get(),
      adminDb.collection('questionAttempts').get(),
    ]);

    const statsByQ = new Map<string, { attempts: number; correct: number; skipped: number; earnedSum: number; maxSum: number }>();

    ansSnap.docs.forEach((d) => {
      const a = d.data();
      const qId = a.questionId;
      if (!qId) return;
      if (!statsByQ.has(qId)) statsByQ.set(qId, { attempts: 0, correct: 0, skipped: 0, earnedSum: 0, maxSum: 0 });
      const st = statsByQ.get(qId)!;
      st.attempts++;
      const hasAnswer = a.selectedAnswer !== null && a.selectedAnswer !== undefined && a.selectedAnswer !== ''
        || (typeof a.textAnswer === 'string' && a.textAnswer.trim().length > 0)
        || Boolean(a.matchingAnswer)
        || (Array.isArray(a.orderingAnswer) && a.orderingAnswer.length > 0)
        || Boolean(a.submissionId);
      if (!hasAnswer) st.skipped++;
      if (a.isCorrect) st.correct++;
      st.earnedSum += Number(a.earnedMarks || 0);
      st.maxSum += Number(a.maxMarks || 10);
    });

    qaSnap.docs.forEach((d) => {
      const qa = d.data();
      const qId = qa.questionId;
      if (!qId) return;
      if (!statsByQ.has(qId)) statsByQ.set(qId, { attempts: 0, correct: 0, skipped: 0, earnedSum: 0, maxSum: 0 });
      const st = statsByQ.get(qId)!;
      // Avoid double counting if studentAnswers already recorded from exam
      if (!qa.examAttemptId) {
        st.attempts++;
        if (qa.isCorrect) st.correct++;
        st.earnedSum += Number(qa.earnedMarks || 0);
        st.maxSum += Number(qa.maxMarks || 10);
      }
    });

    const analyzed = qSnap.docs
      .map((d) => {
        const q = d.data();
        if (!isSubjectInScope(q.subjectId || '', scope)) return null;
        const st = statsByQ.get(d.id) || { attempts: 0, correct: 0, skipped: 0, earnedSum: 0, maxSum: 0 };
        const accuracyRate = st.attempts > 0 ? Math.round((st.correct / st.attempts) * 100) : null;
        const skipRate = st.attempts > 0 ? Math.round((st.skipped / st.attempts) * 100) : 0;

        let empiricalDifficulty = q.difficulty || 'medium';
        if (accuracyRate !== null) {
          if (accuracyRate >= 80) empiricalDifficulty = 'easy';
          else if (accuracyRate >= 50) empiricalDifficulty = 'medium';
          else if (accuracyRate >= 25) empiricalDifficulty = 'hard';
          else empiricalDifficulty = 'very_hard';
        }

        const flagReasons: string[] = [];
        if (st.attempts >= 2 && accuracyRate !== null) {
          if (q.difficulty === 'easy' && accuracyRate < 45) {
            flagReasons.push('مصنف سهل لكن نسبة النجاح أقل من 45%');
          }
          if ((q.difficulty === 'hard' || q.difficulty === 'very_hard') && accuracyRate > 85) {
            flagReasons.push('مصنف صعب لكن نسبة النجاح تتجاوز 85%');
          }
          if (skipRate >= 40) {
            flagReasons.push('نسبة تخطي السؤال مرتفعة (>= 40%)');
          }
        }
        if (!q.solution && !q.explanation) {
          flagReasons.push('يفتقر إلى حل نموذجي أو شرح');
        }

        return {
          id: d.id,
          questionText: q.questionText || '',
          topic: q.topic || 'عام',
          subjectId: q.subjectId || '',
          questionType: q.questionType || 'mcq',
          declaredDifficulty: q.difficulty || 'medium',
          empiricalDifficulty,
          status: q.status || 'published',
          attemptsCount: st.attempts,
          accuracyRate,
          skipRate,
          flagged: flagReasons.length > 0,
          flagReasons,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => (b.flagged ? 1 : 0) - (a.flagged ? 1 : 0) || b.attemptsCount - a.attemptsCount);

    return res.json({ questions: analyzed });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 8. Curriculum & Content Review / Error Discovery
supervisorRouter.get('/curriculum-review', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) return res.json({ items: [], reviews: [] });

    const [subjectsSnap, chaptersSnap, lessonsSnap, textbooksSnap, examsSnap, reviewsSnap] = await Promise.all([
      adminDb.collection('subjects').get(),
      adminDb.collection('chapters').get(),
      adminDb.collection('lessons').get(),
      adminDb.collection('textbooks').get(),
      adminDb.collection('exams').get(),
      adminDb.collection('supervisorReviews').get(),
    ]);

    const reviews = reviewsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((r) => role === 'admin' || role === 'super_admin' || r.supervisorId === uid)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    const latestReviewByTarget = new Map<string, any>();
    for (const r of reviews) {
      if (!latestReviewByTarget.has(r.targetId)) latestReviewByTarget.set(r.targetId, r);
    }

    const items: any[] = [];
    subjectsSnap.docs.forEach((d) => {
      const s = d.data();
      if (!isSubjectInScope(d.id, scope)) return;
      items.push({
        targetType: 'subject',
        targetId: d.id,
        title: s.nameAr || s.title || d.id,
        subtitle: s.gradeLevel || 'مادة دراسية',
        status: s.status || 'published',
        latestReview: latestReviewByTarget.get(d.id) || null,
      });
    });

    lessonsSnap.docs.forEach((d) => {
      const l = d.data();
      if (!isSubjectInScope(l.subjectId || '', scope)) return;
      items.push({
        targetType: 'lesson',
        targetId: d.id,
        title: l.title || d.id,
        subtitle: `درس • ${l.hasSummary ? 'ملخص متاح' : 'بدون ملخص'}`,
        status: l.status || 'published',
        latestReview: latestReviewByTarget.get(d.id) || null,
      });
    });

    textbooksSnap.docs.forEach((d) => {
      const t = d.data();
      if (!isSubjectInScope(t.subjectId || '', scope)) return;
      items.push({
        targetType: 'textbook',
        targetId: d.id,
        title: t.title || d.id,
        subtitle: `كتاب رقمي • ${t.totalPages || 0} صفحة`,
        status: t.status || 'published',
        latestReview: latestReviewByTarget.get(d.id) || null,
      });
    });

    examsSnap.docs.forEach((d) => {
      const e = d.data();
      if (!isSubjectInScope(e.subjectId || '', scope)) return;
      items.push({
        targetType: 'exam',
        targetId: d.id,
        title: e.title || d.id,
        subtitle: `امتحان • ${e.durationMinutes || 0} دقيقة`,
        status: e.status || 'draft',
        latestReview: latestReviewByTarget.get(d.id) || null,
      });
    });

    chaptersSnap.docs.forEach((d) => {
      const c = d.data();
      if (!isSubjectInScope(c.subjectId || '', scope)) return;
      items.push({
        targetType: 'chapter',
        targetId: d.id,
        title: c.title || d.id,
        subtitle: 'فصل دراسي',
        status: c.status || 'published',
        latestReview: latestReviewByTarget.get(d.id) || null,
      });
    });

    return res.json({ items, reviews });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 9. Create Review / Flag Error / Approve Content
supervisorRouter.post('/reviews', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const supervisorName = (req as any).user.name || (req as any).user.email || 'المشرف التربوي';
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) {
      return res.status(403).json({ error: 'لم يتم تعيين نطاق إشرافي لهذا الحساب بعد.' });
    }

    const { targetType, targetId, targetTitle, decision, errorType, notes } = req.body || {};
    if (!targetType || !targetId || !decision) {
      return res.status(400).json({ error: 'targetType, targetId, and decision are required.' });
    }

    const nowIso = new Date().toISOString();
    const revRef = adminDb.collection('supervisorReviews').doc();
    const reviewData = {
      id: revRef.id,
      supervisorId: uid,
      supervisorName,
      targetType,
      targetId,
      targetTitle: targetTitle || targetId,
      decision,
      errorType: errorType || 'none',
      notes: String(notes || '').trim(),
      resolved: decision === 'approved',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const batch = adminDb.batch();
    batch.set(revRef, reviewData);

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: uid,
      actorId: uid,
      actorName: supervisorName,
      actorRole: role,
      action: `SUPERVISOR_REVIEW_${String(decision).toUpperCase()}`,
      targetType: String(targetType).toUpperCase(),
      targetId,
      details: { reviewId: revRef.id, errorType: reviewData.errorType, notes: reviewData.notes },
      createdAt: nowIso,
      timestamp: nowIso,
    });
    await batch.commit();

    return res.json({ success: true, review: reviewData });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 10. Resolve flagged error
supervisorRouter.patch('/reviews/:reviewId/resolve', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const { reviewId } = req.params;
    const uid = (req as any).user.uid;
    const nowIso = new Date().toISOString();

    const ref = adminDb.collection('supervisorReviews').doc(reviewId);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: 'سجل المراجعة غير موجود.' });

    await ref.update({
      resolved: true,
      resolvedAt: nowIso,
      resolvedBy: uid,
      updatedAt: nowIso,
    });

    const updated = await ref.get();
    return res.json({ success: true, review: { id: updated.id, ...updated.data() } });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 11. Teacher Performance Monitoring (within scope)
supervisorRouter.get('/teachers', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) return res.json({ teachers: [] });

    const [rolesSnap, submissionsSnap, examsSnap, recsSnap] = await Promise.all([
      adminDb.collection('userRoles').get(),
      adminDb.collection('studentSubmissions').get(),
      adminDb.collection('exams').get(),
      adminDb.collection('supervisorRecommendations').where('targetType', '==', 'teacher').get(),
    ]);

    const teachers = rolesSnap.docs
      .filter((d) => d.data().role === 'teacher' && isTeacherInScope(d.id, scope))
      .map((d) => ({
        uid: d.id,
        name: d.data().name || d.data().email || d.id,
        email: d.data().email || '',
        gradedPapersCount: 0,
        turnaroundHoursList: [] as number[],
        examsCreatedCount: 0,
        recommendationsCount: 0,
      }));

    const teacherById = new Map(teachers.map((t) => [t.uid, t]));

    submissionsSnap.docs.forEach((d) => {
      const s = d.data();
      if (s.gradedBy && teacherById.has(s.gradedBy)) {
        const t = teacherById.get(s.gradedBy)!;
        t.gradedPapersCount++;
        if (s.submittedAt && s.gradedAt) {
          const hrs = (new Date(s.gradedAt).getTime() - new Date(s.submittedAt).getTime()) / (1000 * 60 * 60);
          if (!Number.isNaN(hrs) && hrs >= 0 && hrs < 720) t.turnaroundHoursList.push(hrs);
        }
      }
    });

    examsSnap.docs.forEach((d) => {
      const e = d.data();
      if (e.createdBy && teacherById.has(e.createdBy)) {
        teacherById.get(e.createdBy)!.examsCreatedCount++;
      }
    });

    recsSnap.docs.forEach((d) => {
      const r = d.data();
      if (r.targetId && teacherById.has(r.targetId)) {
        teacherById.get(r.targetId)!.recommendationsCount++;
      }
    });

    const result = teachers.map((t) => ({
      uid: t.uid,
      name: t.name,
      email: t.email,
      gradedPapersCount: t.gradedPapersCount,
      avgTurnaroundHours:
        t.turnaroundHoursList.length > 0
          ? Math.round((t.turnaroundHoursList.reduce((a, b) => a + b, 0) / t.turnaroundHoursList.length) * 10) / 10
          : null,
      examsCreatedCount: t.examsCreatedCount,
      recommendationsCount: t.recommendationsCount,
    }));

    return res.json({ teachers: result });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 12. Recommendations (Get & Send)
supervisorRouter.get('/recommendations', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) return res.json({ recommendations: [] });

    const snap = await adminDb.collection('supervisorRecommendations').get();
    const recommendations = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((r) => role === 'admin' || role === 'super_admin' || r.supervisorId === uid)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return res.json({ recommendations });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

supervisorRouter.post('/recommendations', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const supervisorName = (req as any).user.name || (req as any).user.email || 'المشرف التربوي';
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) {
      return res.status(403).json({ error: 'لم يتم تعيين نطاق إشرافي لهذا الحساب بعد.' });
    }

    const { targetType, targetId, targetName, title, message, priority = 'normal', notifyParent = false } = req.body || {};
    if (!targetType || !targetId || !title || !message) {
      return res.status(400).json({ error: 'targetType, targetId, title, and message are required.' });
    }

    // Scope enforcement when targeting student or teacher
    if (targetType === 'student') {
      const sDoc = await adminDb.collection('students').doc(targetId).get();
      if (!sDoc.exists || !isStudentInScope({ id: sDoc.id, ...sDoc.data() }, scope)) {
        return res.status(403).json({ error: 'الطالب المستهدف خارج نطاق الصلاحيات الإشرافية.' });
      }
    } else if (targetType === 'teacher') {
      if (!isTeacherInScope(targetId, scope)) {
        return res.status(403).json({ error: 'الأستاذ المستهدف خارج نطاق الصلاحيات الإشرافية.' });
      }
    }

    const nowIso = new Date().toISOString();
    const recRef = adminDb.collection('supervisorRecommendations').doc();
    const recData = {
      id: recRef.id,
      supervisorId: uid,
      supervisorName,
      targetType,
      targetId,
      targetName: targetName || targetId,
      title: String(title).trim(),
      message: String(message).trim(),
      priority,
      status: 'sent',
      createdAt: nowIso,
    };

    const batch = adminDb.batch();
    batch.set(recRef, recData);
    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      actorUid: uid,
      actorId: uid,
      actorName: supervisorName,
      actorRole: role,
      action: 'SEND_SUPERVISOR_RECOMMENDATION',
      targetType: String(targetType).toUpperCase(),
      targetId,
      details: { recommendationId: recRef.id, title: recData.title },
      createdAt: nowIso,
      timestamp: nowIso,
    });
    await batch.commit();

    // Notify target user(s) with deduplication
    if (targetType === 'student' || targetType === 'teacher') {
      await emitDeduplicatedNotification({
        dedupKey: `sup_rec_${recRef.id}_${targetId}`,
        recipientType: targetType,
        recipientId: targetId,
        studentId: targetType === 'student' ? targetId : undefined,
        type: 'announcement',
        category: 'SUPERVISOR_RECOMMENDATION',
        title: `توصية تربوية: ${recData.title}`,
        message: `${supervisorName}: ${recData.message}`,
        actionUrl: targetType === 'student' ? '/student/notifications' : '/admin/teacher-dashboard',
        priority: priority === 'high' ? 'high' : 'normal',
      });

      if (targetType === 'student' && notifyParent) {
        const parentIds = await getActiveParentIds(targetId);
        for (const parentId of parentIds) {
          await emitDeduplicatedNotification({
            dedupKey: `sup_rec_${recRef.id}_parent_${parentId}`,
            recipientType: 'parent',
            recipientId: parentId,
            studentId: targetId,
            type: 'announcement',
            category: 'SUPERVISOR_RECOMMENDATION',
            title: `توجيه تربوي للطالب ${recData.targetName}: ${recData.title}`,
            message: `${supervisorName}: ${recData.message}`,
            actionUrl: `/parent?studentId=${targetId}`,
            priority: priority === 'high' ? 'high' : 'normal',
          });
        }
      }
    }

    return res.json({ success: true, recommendation: recData });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 13. Exportable CSV / JSON Reports within scope
supervisorRouter.get('/reports/export', authenticate, requireRoles(['supervisor', 'admin', 'super_admin']), async (req, res) => {
  if (!adminDb) return res.status(503).json({ error: 'Firebase Admin DB not initialized.' });

  try {
    const uid = (req as any).user.uid;
    const role = (req as any).userRole;
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const scope = await loadSupervisorScope(uid, role);
    if (!scope.hasAssignedScope) {
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        return res.send('\uFEFFالاسم,المدرسة,الصف,عدد الامتحانات,متوسط الدرجة,متوسط الإتقان\n');
      }
      return res.json({ rows: [] });
    }

    const [studentsSnap, attemptsSnap, masterySnap] = await Promise.all([
      adminDb.collection('students').get(),
      adminDb.collection('attempts').get(),
      adminDb.collection('studentTopicMastery').get(),
    ]);

    const scopedStudents = studentsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((s) => isStudentInScope(s, scope));

    const rows = scopedStudents.map((s) => {
      const sAtt = attemptsSnap.docs
        .map((d) => d.data())
        .filter((a) => a.studentId === s.id && (a.status === 'submitted' || a.status === 'graded'));
      const sMas = masterySnap.docs.map((d) => d.data()).filter((m) => m.studentId === s.id);

      const avgScore = sAtt.length > 0 ? Math.round(sAtt.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / sAtt.length) : 0;
      const avgMastery = sMas.length > 0 ? Math.round(sMas.reduce((sum, m) => sum + Number(m.masteryScore || 0), 0) / sMas.length) : 0;

      return {
        studentId: s.id,
        fullName: s.fullName || '',
        schoolName: s.schoolName || '',
        gradeLevel: s.gradeLevel || s.academicYear || '',
        examsCount: sAtt.length,
        averageScore: avgScore,
        averageMastery: avgMastery,
      };
    });

    if (format === 'csv') {
      const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['الاسم الكامل', 'المدرسة', 'الصف', 'عدد الامتحانات', 'متوسط الدرجة (%)', 'متوسط الإتقان (%)'].join(',');
      const lines = rows.map((r) => [esc(r.fullName), esc(r.schoolName), esc(r.gradeLevel), r.examsCount, r.averageScore, r.averageMastery].join(','));
      const csv = '\uFEFF' + [header, ...lines].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="supervisor-report.csv"');
      return res.send(csv);
    }

    return res.json({ generatedAt: new Date().toISOString(), rows });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});
