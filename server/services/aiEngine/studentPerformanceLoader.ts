import { adminDb } from '../../lib/firebaseAdmin';
import { getSupabaseAdminClient } from '../../lib/supabaseAdmin';
import { buildAnonymizedStudentMetrics } from './piiSanitizer';
import type { AnonymizedStudentMetrics } from './types';

/**
 * Loads a student's real academic performance across Firestore and Supabase
 * while strictly scrubbing ALL personal identifiers (name, email, phone, uid, school, governorate)
 * before returning an anonymized analytics snapshot safe to pass to Gemini.
 */
export async function loadAnonymizedStudentMetrics(
  targetStudentId: string,
  callerForbiddenPii: string[] = []
): Promise<AnonymizedStudentMetrics> {
  const forbiddenPii: string[] = [targetStudentId, ...callerForbiddenPii];

  let branch = 'العلمي';
  let questionsAnswered = 0;
  let correctAnswers = 0;
  let streakDays = 0;

  const masteredMap = new Map<string, number>();
  const weakMap = new Map<string, { accuracy: number; attempts: number }>();
  const categorySummary: Record<string, number> = {};
  const recurringMistakes: Array<{
    topic: string;
    category: string;
    diagnosis: string;
    attemptCount: number;
  }> = [];
  const recentExams: Array<{ titleOrChapter: string; percentage: number; passed: boolean }> = [];
  const focusTopics = new Set<string>();

  // 1. Load from Firestore
  if (adminDb && targetStudentId) {
    const [studentDoc, statsDoc, masterySnap, attemptsSnap, mistakesSnap, resultsSnap, plansSnap] =
      await Promise.all([
        adminDb.collection('students').doc(targetStudentId).get().catch(() => null),
        adminDb.collection('studentStats').doc(targetStudentId).get().catch(() => null),
        adminDb
          .collection('studentTopicMastery')
          .where('studentId', '==', targetStudentId)
          .limit(30)
          .get()
          .catch(() => null),
        adminDb
          .collection('questionAttempts')
          .where('studentId', '==', targetStudentId)
          .limit(120)
          .get()
          .catch(() => null),
        adminDb
          .collection('studentMistakes')
          .where('studentId', '==', targetStudentId)
          .limit(40)
          .get()
          .catch(() => null),
        adminDb
          .collection('examAttempts')
          .where('studentId', '==', targetStudentId)
          .limit(15)
          .get()
          .catch(() => null),
        adminDb
          .collection('studyPlans')
          .where('studentId', '==', targetStudentId)
          .limit(3)
          .get()
          .catch(() => null),
      ]);

    if (studentDoc?.exists) {
      const s = studentDoc.data() || {};
      if (s.fullName) forbiddenPii.push(String(s.fullName));
      if (s.email) forbiddenPii.push(String(s.email));
      if (s.phone) forbiddenPii.push(String(s.phone));
      if (s.parentPhone) forbiddenPii.push(String(s.parentPhone));
      if (s.school) forbiddenPii.push(String(s.school));
      if (s.studentCode) forbiddenPii.push(String(s.studentCode));
      if (s.branch) branch = String(s.branch);
    }

    if (statsDoc?.exists) {
      const st = statsDoc.data() || {};
      questionsAnswered = Math.max(questionsAnswered, Number(st.questionsAnswered || 0));
      correctAnswers = Math.max(correctAnswers, Number(st.correctAnswers || 0));
      streakDays = Math.max(streakDays, Number(st.currentStreak || st.streakDays || 0));
    }

    if (masterySnap && !masterySnap.empty) {
      for (const doc of masterySnap.docs) {
        const m = doc.data();
        const topic = String(m.topic || doc.id);
        const acc = Number(m.accuracy ?? m.masteryScore ?? 0);
        const attempts = Number(m.attemptCount || 1);
        if (acc >= 75) {
          masteredMap.set(topic, acc);
        } else {
          weakMap.set(topic, { accuracy: acc, attempts });
        }
      }
    } else if (attemptsSnap && !attemptsSnap.empty) {
      const topicAgg: Record<string, { total: number; correct: number }> = {};
      for (const doc of attemptsSnap.docs) {
        const a = doc.data();
        questionsAnswered += 1;
        if (a.isCorrect) correctAnswers += 1;
        const topic = String(a.topic || a.chapterTitle || a.chapterId || 'موضوع عام');
        if (!topicAgg[topic]) topicAgg[topic] = { total: 0, correct: 0 };
        topicAgg[topic].total += 1;
        if (a.isCorrect) topicAgg[topic].correct += 1;
      }
      for (const [topic, agg] of Object.entries(topicAgg)) {
        const acc = Math.round((agg.correct / agg.total) * 100);
        if (acc >= 75 && agg.total >= 2) masteredMap.set(topic, acc);
        else if (acc < 75) weakMap.set(topic, { accuracy: acc, attempts: agg.total });
      }
    }

    if (mistakesSnap && !mistakesSnap.empty) {
      for (const doc of mistakesSnap.docs) {
        const mk = doc.data();
        const cat = String(mk.mistakeCategory || mk.mistakeType || 'Conceptual');
        categorySummary[cat] = (categorySummary[cat] || 0) + 1;
        if (!mk.resolved) {
          recurringMistakes.push({
            topic: String(mk.topic || 'عام'),
            category: cat,
            diagnosis: String(mk.diagnosis || ''),
            attemptCount: Number(mk.attemptCount || 1),
          });
        }
      }
    }

    if (resultsSnap && !resultsSnap.empty) {
      for (const doc of resultsSnap.docs) {
        const ex = doc.data();
        recentExams.push({
          titleOrChapter: String(ex.examTitle || ex.chapterTitle || 'امتحان'),
          percentage: Number(ex.percentage ?? ex.scorePercent ?? 0),
          passed: Boolean(ex.passed ?? Number(ex.percentage || 0) >= 50),
        });
      }
    }

    if (plansSnap && !plansSnap.empty) {
      const plan = plansSnap.docs[0].data();
      if (Array.isArray(plan.focusTopics)) {
        plan.focusTopics.forEach((t: any) => {
          if (t) focusTopics.add(String(t));
        });
      }
    }
  }

  // 2. Merge Supabase performance metrics (if UUID & Supabase configured)
  const sb = getSupabaseAdminClient();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (sb && uuidRe.test(targetStudentId)) {
    try {
      const [profileRes, statsRes, mistakesRes, resultsRes] = await Promise.all([
        sb
          .from('profiles')
          .select('full_name, email, phone, parent_phone, school_name, student_code, branch')
          .eq('id', targetStudentId)
          .maybeSingle(),
        sb.from('student_stats').select('*').eq('student_id', targetStudentId).maybeSingle(),
        sb
          .from('student_mistakes')
          .select('topic, mistake_category, diagnosis, resolved')
          .eq('student_id', targetStudentId)
          .limit(30),
        sb
          .from('student_results')
          .select('percentage, passed, exam_id')
          .eq('student_id', targetStudentId)
          .order('published_at', { ascending: false })
          .limit(10),
      ]);

      if (profileRes.data) {
        const p = profileRes.data;
        if (p.full_name) forbiddenPii.push(String(p.full_name));
        if (p.email) forbiddenPii.push(String(p.email));
        if (p.phone) forbiddenPii.push(String(p.phone));
        if (p.parent_phone) forbiddenPii.push(String(p.parent_phone));
        if (p.school_name) forbiddenPii.push(String(p.school_name));
        if (p.student_code) forbiddenPii.push(String(p.student_code));
        if (p.branch) branch = String(p.branch);
      }

      if (statsRes.data) {
        const st = statsRes.data;
        questionsAnswered = Math.max(questionsAnswered, Number(st.questions_answered || 0));
        correctAnswers = Math.max(correctAnswers, Number(st.correct_answers || 0));
        streakDays = Math.max(streakDays, Number(st.current_streak || 0));
        if (st.weak_topics && typeof st.weak_topics === 'object') {
          for (const [topic, score] of Object.entries(st.weak_topics as Record<string, any>)) {
            if (!weakMap.has(topic)) {
              weakMap.set(topic, { accuracy: Number(score || 40), attempts: 1 });
            }
          }
        }
      }

      if (Array.isArray(mistakesRes.data)) {
        for (const mk of mistakesRes.data) {
          const cat = String(mk.mistake_category || 'Conceptual');
          categorySummary[cat] = (categorySummary[cat] || 0) + 1;
          if (!mk.resolved) {
            recurringMistakes.push({
              topic: String(mk.topic || 'عام'),
              category: cat,
              diagnosis: String(mk.diagnosis || ''),
              attemptCount: 1,
            });
          }
        }
      }

      if (Array.isArray(resultsRes.data)) {
        for (const r of resultsRes.data) {
          recentExams.push({
            titleOrChapter: `اختبار (${r.exam_id})`,
            percentage: Number(r.percentage || 0),
            passed: Boolean(r.passed),
          });
        }
      }
    } catch (err) {
      console.warn('[AI Engine] Supabase student metrics fetch skipped:', err);
    }
  }

  recurringMistakes.sort((a, b) => b.attemptCount - a.attemptCount);

  return buildAnonymizedStudentMetrics({
    gradeLevel: 'السادس الإعدادي',
    branch,
    questionsAnswered,
    correctAnswers,
    streakDays,
    masteredTopics: Array.from(masteredMap.entries()).map(([topic, accuracy]) => ({
      topic,
      accuracy,
    })),
    weakTopics: Array.from(weakMap.entries())
      .map(([topic, v]) => ({ topic, accuracy: v.accuracy, attempts: v.attempts }))
      .sort((a, b) => a.accuracy - b.accuracy),
    mistakeCategorySummary: categorySummary,
    recurringMistakePatterns: recurringMistakes,
    recentExamScores: recentExams,
    activePlanFocusTopics: Array.from(focusTopics),
    forbiddenPii,
  });
}
