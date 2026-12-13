import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../firebase/config';
import { questionBankService } from './questionBankService';
import {
  StudentQuestionAttempt,
  Question,
  Chapter,
  Attempt,
  Exam,
  StudentMistakeRecord,
  Subject,
} from '../types';

export type MasteryLevel = 'FOUNDATION' | 'REVIEW' | 'GOOD' | 'MASTERED' | 'INSUFFICIENT_DATA' | 'UNKNOWN';

export interface TopicMastery {
  topic: string;
  chapterId?: string;
  unitId?: string;
  attemptCount: number;
  correctCount: number;
  wrongCount: number;
  accuracy: number;
  recentAccuracy: number; // Last 5 attempts
  masteryLevel: MasteryLevel;
  hasSufficientData?: boolean;
  lastAttemptAt?: string;
}

export interface ComprehensiveAcademicAnalysis {
  overallSuccessRate: number;
  totalQuestionsAnswered: number;
  totalExamsTaken: number;
  averageExamScore: number;
  unresolvedMistakesCount: number;
  verifiedMistakesCount: number;
  performanceTrend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  subjectStats: Array<{
    subjectId: string;
    subjectTitle: string;
    attemptsCount: number;
    averageScore: number;
  }>;
  chapterStats: Array<{
    chapterId: string;
    chapterTitle: string;
    attemptsCount: number;
    correctCount: number;
    accuracy: number;
  }>;
  topicMasteries: TopicMastery[];
  strengths: TopicMastery[];
  weaknesses: TopicMastery[];
  mistakeBreakdown: Array<{
    category: string;
    count: number;
    resolvedCount: number;
  }>;
  examTimeline: Array<{
    attemptId: string;
    examId: string;
    examTitle: string;
    date: string;
    percentage: number;
    earnedMarks: number;
    totalMarks: number;
    passed: boolean;
    gradingStatus?: string;
  }>;
}

function toIso(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val?.toDate === 'function') {
    try {
      const d = val.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
    } catch {
      return '';
    }
  }
  if (typeof val?.seconds === 'number' && Number.isFinite(val.seconds)) {
    const d = new Date(val.seconds * 1000);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  return '';
}

export const masteryService = {
  async calculateTopicMastery(studentId: string): Promise<TopicMastery[]> {
    const attemptsQ = query(
      collection(db, 'questionAttempts'),
      where('studentId', '==', studentId)
    );

    const attemptsSnap = await getDocs(attemptsQ);
    const attempts = attemptsSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as StudentQuestionAttempt));

    if (attempts.length === 0) return [];

    const questionIdSet = new Set(attempts.map(a => a.questionId).filter(Boolean));
    const questions: Record<string, Question> = {};

    if (questionIdSet.size > 0) {
      const bankQuestions = await questionBankService.getQuestions().catch(() => []);
      bankQuestions.forEach((q) => {
        if (q?.id && questionIdSet.has(q.id)) {
          questions[q.id] = q;
        }
      });
    }

    const topicStats: Record<
      string,
      {
        chapterId?: string;
        unitId?: string;
        attempts: { isCorrect: boolean; createdAt: string }[];
      }
    > = {};

    attempts.forEach(attempt => {
      const q = questions[attempt.questionId];
      const topicKey = q?.topic || attempt.topic || attempt.topicId || q?.chapterId || attempt.chapterId || 'عام';

      if (!topicStats[topicKey]) {
        topicStats[topicKey] = {
          chapterId: q?.chapterId || attempt.chapterId,
          unitId: q?.unitId,
          attempts: [],
        };
      }
      topicStats[topicKey].attempts.push({
        isCorrect: Boolean(attempt.isCorrect),
        createdAt: toIso(attempt.createdAt) || new Date().toISOString(),
      });
    });

    const result: TopicMastery[] = [];

    for (const [topic, data] of Object.entries(topicStats)) {
      const sortedAttempts = data.attempts.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      const attemptCount = sortedAttempts.length;
      const correctCount = sortedAttempts.filter(a => a.isCorrect).length;
      const wrongCount = attemptCount - correctCount;
      const accuracy = attemptCount > 0 ? Math.round((correctCount / attemptCount) * 100) : 0;

      const recentAttempts = sortedAttempts.slice(0, 5);
      const recentCorrect = recentAttempts.filter(a => a.isCorrect).length;
      const recentAccuracy = recentAttempts.length > 0 ? Math.round((recentCorrect / recentAttempts.length) * 100) : 0;

      let masteryLevel: MasteryLevel = 'INSUFFICIENT_DATA';
      if (attemptCount < 2) {
        masteryLevel = 'INSUFFICIENT_DATA';
      } else {
        if (accuracy >= 85 && (attemptCount >= 3 ? recentAccuracy >= 80 : true)) masteryLevel = 'MASTERED';
        else if (accuracy >= 65 && (attemptCount >= 3 ? recentAccuracy >= 60 : true)) masteryLevel = 'GOOD';
        else if (accuracy >= 40) masteryLevel = 'REVIEW';
        else masteryLevel = 'FOUNDATION';
      }

      result.push({
        topic,
        chapterId: data.chapterId,
        unitId: data.unitId,
        attemptCount,
        correctCount,
        wrongCount,
        accuracy,
        recentAccuracy,
        masteryLevel,
        hasSufficientData: attemptCount >= 2,
        lastAttemptAt: sortedAttempts[0]?.createdAt,
      });
    }

    return result.sort(
      (a, b) =>
        (b.lastAttemptAt ? new Date(b.lastAttemptAt).getTime() : 0) -
        (a.lastAttemptAt ? new Date(a.lastAttemptAt).getTime() : 0)
    );
  },

  async getWeakTopics(studentId: string): Promise<TopicMastery[]> {
    const masteries = await this.calculateTopicMastery(studentId);
    return masteries
      .filter(m => (m.masteryLevel === 'FOUNDATION' || m.masteryLevel === 'REVIEW' || m.accuracy < 65) && m.attemptCount >= 2)
      .sort((a, b) => a.accuracy - b.accuracy);
  },

  async getStrongTopics(studentId: string): Promise<TopicMastery[]> {
    const masteries = await this.calculateTopicMastery(studentId);
    return masteries
      .filter(m => (m.masteryLevel === 'MASTERED' || m.masteryLevel === 'GOOD') && m.attemptCount >= 2)
      .sort((a, b) => b.accuracy - a.accuracy);
  },

  async getComprehensiveAcademicAnalysis(studentId: string): Promise<ComprehensiveAcademicAnalysis> {
    const [
      topicMasteries,
      attemptsSnap,
      examsSnap,
      mistakesSnap,
      chaptersSnap,
      subjectsSnap,
    ] = await Promise.all([
      this.calculateTopicMastery(studentId),
      getDocs(query(collection(db, 'attempts'), where('studentId', '==', studentId))),
      getDocs(query(collection(db, 'exams'), where('status', '==', 'published'))).catch(() => ({ docs: [] } as any)),
      getDocs(query(collection(db, 'studentMistakes'), where('studentId', '==', studentId))),
      getDocs(query(collection(db, 'chapters'), where('status', '==', 'published'))).catch(() => ({ docs: [] } as any)),
      getDocs(collection(db, 'subjects')).catch(() => ({ docs: [] } as any)),
    ]);

    const examsMap = new Map<string, Exam>();
    examsSnap.docs.forEach((d: any) => examsMap.set(d.id, { id: d.id, ...d.data() } as Exam));

    const chaptersMap = new Map<string, string>();
    chaptersSnap.docs.forEach(d => chaptersMap.set(d.id, (d.data() as Chapter).title || d.id));

    const subjectsMap = new Map<string, string>();
    subjectsSnap.docs.forEach((d: any) => {
      const data = d.data() as Subject & { title?: string };
      subjectsMap.set(d.id, data.nameAr || data.title || data.nameEn || d.id);
    });

    const submittedAttempts = attemptsSnap.docs
      .map(d => ({ id: d.id, ...(d.data() as any) } as Attempt))
      .filter(a => a.status === 'submitted' || a.status === 'graded');

    const examTimeline = submittedAttempts
      .map(a => {
        const exam = examsMap.get(a.examId);
        const date = toIso(a.submittedAt) || toIso(a.startedAt) || new Date().toISOString();
        return {
          attemptId: a.id,
          examId: a.examId,
          examTitle: exam?.title || 'امتحان',
          date,
          percentage: Number(a.percentage || 0),
          earnedMarks: Number(a.earnedMarks || 0),
          totalMarks: Number(a.totalMarks || exam?.totalMarks || 100),
          passed: Boolean(a.passed),
          gradingStatus: a.gradingStatus,
        };
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // Subject aggregation from exam attempts
    const subjectAgg: Record<string, { sum: number; count: number }> = {};
    submittedAttempts.forEach(a => {
      const exam = examsMap.get(a.examId);
      const sId = a.subjectId || exam?.subjectId || 'math';
      if (!subjectAgg[sId]) subjectAgg[sId] = { sum: 0, count: 0 };
      subjectAgg[sId].sum += Number(a.percentage || 0);
      subjectAgg[sId].count += 1;
    });

    const subjectStats = Object.entries(subjectAgg).map(([subjectId, val]) => ({
      subjectId,
      subjectTitle: subjectsMap.get(subjectId) || (subjectId === 'math' ? 'الرياضيات' : subjectId),
      attemptsCount: val.count,
      averageScore: val.count > 0 ? Math.round(val.sum / val.count) : 0,
    }));

    // Chapter aggregation from topicMasteries
    const chapterAgg: Record<string, { attempts: number; correct: number }> = {};
    topicMasteries.forEach(tm => {
      const chId = tm.chapterId || 'general';
      if (!chapterAgg[chId]) chapterAgg[chId] = { attempts: 0, correct: 0 };
      chapterAgg[chId].attempts += tm.attemptCount;
      chapterAgg[chId].correct += tm.correctCount;
    });

    const chapterStats = Object.entries(chapterAgg)
      .map(([chapterId, val]) => ({
        chapterId,
        chapterTitle: chaptersMap.get(chapterId) || (chapterId === 'general' ? 'مواضيع عامة' : chapterId),
        attemptsCount: val.attempts,
        correctCount: val.correct,
        accuracy: val.attempts > 0 ? Math.round((val.correct / val.attempts) * 100) : 0,
      }))
      .sort((a, b) => b.attemptsCount - a.attemptsCount);

    // Mistakes breakdown
    const mistakes = mistakesSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as StudentMistakeRecord));
    const mistakeAgg: Record<string, { count: number; resolvedCount: number }> = {};
    mistakes.forEach(m => {
      const cat = m.mistakeCategory || m.mistakeType || 'Conceptual';
      if (!mistakeAgg[cat]) mistakeAgg[cat] = { count: 0, resolvedCount: 0 };
      mistakeAgg[cat].count += 1;
      if (m.resolved) mistakeAgg[cat].resolvedCount += 1;
    });

    const mistakeBreakdown = Object.entries(mistakeAgg)
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.count - a.count);

    const totalQuestionsAnswered = topicMasteries.reduce((sum, t) => sum + t.attemptCount, 0);
    const totalCorrect = topicMasteries.reduce((sum, t) => sum + t.correctCount, 0);
    const overallSuccessRate = totalQuestionsAnswered > 0 ? Math.round((totalCorrect / totalQuestionsAnswered) * 100) : 0;

    const averageExamScore =
      submittedAttempts.length > 0
        ? Math.round(submittedAttempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / submittedAttempts.length)
        : 0;

    const strengths = topicMasteries.filter(t => t.attemptCount >= 2 && t.accuracy >= 70).sort((a, b) => b.accuracy - a.accuracy);
    const weaknesses = topicMasteries.filter(t => t.attemptCount >= 2 && t.accuracy < 70).sort((a, b) => a.accuracy - b.accuracy);

    return {
      overallSuccessRate,
      totalQuestionsAnswered,
      totalExamsTaken: submittedAttempts.length,
      averageExamScore,
      unresolvedMistakesCount: mistakes.filter(m => !m.resolved).length,
      verifiedMistakesCount: mistakes.filter(m => m.teacherVerified || m.source === 'TEACHER_VERIFIED').length,
      performanceTrend: this.getPerformanceTrend(studentId, topicMasteries),
      subjectStats,
      chapterStats,
      topicMasteries,
      strengths,
      weaknesses,
      mistakeBreakdown,
      examTimeline,
    };
  },

  getMasteryLabel(level: MasteryLevel): string {
    switch (level) {
      case 'FOUNDATION':
        return 'يحتاج تأسيس';
      case 'REVIEW':
        return 'يحتاج مراجعة';
      case 'GOOD':
        return 'جيد';
      case 'MASTERED':
        return 'متقن';
      case 'INSUFFICIENT_DATA':
        return 'بيانات غير كافية';
      case 'UNKNOWN':
      default:
        return 'غير محدد';
    }
  },

  getPerformanceTrend(_studentId: string, masteries: TopicMastery[]): 'improving' | 'stable' | 'declining' | 'insufficient_data' {
    if (masteries.length < 2) return 'insufficient_data';

    let improvingCount = 0;
    let decliningCount = 0;

    masteries.forEach(m => {
      if (m.attemptCount >= 3) {
        if (m.recentAccuracy > m.accuracy + 10) improvingCount++;
        else if (m.recentAccuracy < m.accuracy - 10) decliningCount++;
      }
    });

    if (improvingCount > decliningCount) return 'improving';
    if (decliningCount > improvingCount) return 'declining';
    return 'stable';
  },
};
