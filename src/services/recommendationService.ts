import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  Lesson,
  PersonalStudyPlan,
  PersonalStudyPlanItem,
  Question,
} from '../types';
import { masteryService } from './masteryService';
import { mistakeService } from './mistakeService';
import { questionBankService } from './questionBankService';

export const recommendationService = {
  async getDailyStudyPlan(studentId: string, _currentProgress: any[]) {
    const verifiedMistakes = await mistakeService.getStudentMistakes(studentId, false);
    const teacherVerified = verifiedMistakes.filter(m => m.source === 'TEACHER_VERIFIED' || m.teacherVerified);

    let recommendedLesson: Lesson | null = null;
    let recommendedTopic = '';
    let priorityReason = '';

    if (teacherVerified.length > 0) {
      const topMistake = teacherVerified[0];
      recommendedTopic = topMistake.topic;
      priorityReason = `معالجة خطأ مؤكد من الأستاذ في مسألة: ${topMistake.topic}`;

      if (topMistake.lessonId) {
        const lDoc = await getDoc(doc(db, 'lessons', topMistake.lessonId)).catch(() => null);
        if (lDoc && lDoc.exists()) {
          recommendedLesson = { id: lDoc.id, ...(lDoc.data() as any) } as Lesson;
        }
      } else if (topMistake.chapterId) {
        const lSnap = await getDocs(
          query(collection(db, 'lessons'), where('chapterId', '==', topMistake.chapterId), where('status', '==', 'published'), limit(1))
        );
        if (!lSnap.empty) {
          recommendedLesson = { id: lSnap.docs[0].id, ...lSnap.docs[0].data() } as Lesson;
        }
      }
    }

    if (!recommendedLesson) {
      const weakTopics = await masteryService.getWeakTopics(studentId);
      if (weakTopics.length > 0) {
        const weakest = weakTopics[0];
        recommendedTopic = weakest.topic;
        priorityReason = `تقوية المهارات في الموضوع الأقل إتقاناً: ${weakest.topic}`;

        if (weakest.chapterId) {
          const lQuery = query(
            collection(db, 'lessons'),
            where('chapterId', '==', weakest.chapterId),
            where('status', '==', 'published'),
            limit(1)
          );
          const lSnap = await getDocs(lQuery);
          if (!lSnap.empty) {
            recommendedLesson = { id: lSnap.docs[0].id, ...lSnap.docs[0].data() } as Lesson;
          }
        }
      }
    }

    if (!recommendedLesson) {
      const allLessonsSnap = await getDocs(query(collection(db, 'lessons'), where('status', '==', 'published'), limit(1)));
      if (!allLessonsSnap.empty) {
        recommendedLesson = { id: allLessonsSnap.docs[0].id, ...allLessonsSnap.docs[0].data() } as Lesson;
        recommendedTopic = recommendedLesson.title;
        priorityReason = 'مواصلة المنهج الدراسي المقرر';
      }
    }

    const recommendedQuestions = teacherVerified.length > 0 ? 3 : 5;

    return {
      lesson: recommendedLesson,
      topic: recommendedTopic,
      questionCount: recommendedQuestions,
      priorityReason,
      hasVerifiedMistakes: teacherVerified.length > 0,
      message: recommendedLesson
        ? priorityReason
          ? `${priorityReason}: أنصحك بمراجعة درس "${recommendedLesson.title}" ثم حل ${recommendedQuestions} مسائل تدريبية.`
          : `أنصحك بمراجعة درس "${recommendedLesson.title}" ثم حل ${recommendedQuestions} أسئلة تدريبية.`
        : 'تدرب على مسائل بنك الأسئلة المعتمد لتحديد نقاط قوتك وضعفك.',
    };
  },

  async getSavedStudyPlan(studentId: string): Promise<PersonalStudyPlan | null> {
    try {
      const snap = await getDoc(doc(db, 'studyPlans', studentId));
      if (!snap.exists()) return null;
      return { id: snap.id, ...(snap.data() as any) } as PersonalStudyPlan;
    } catch (error) {
      console.error('Error loading study plan:', error);
      return null;
    }
  },

  async generatePersonalizedStudyPlan(params: {
    studentId: string;
    dailyAvailableMinutes: number;
    upcomingExamDate?: string;
    upcomingExamTitle?: string;
  }): Promise<PersonalStudyPlan> {
    const { studentId, dailyAvailableMinutes, upcomingExamDate, upcomingExamTitle } = params;

    const [analysis, unresolvedMistakes, lessonsSnap, publishedQuestions] = await Promise.all([
      masteryService.getComprehensiveAcademicAnalysis(studentId),
      mistakeService.getStudentMistakes(studentId, false),
      getDocs(query(collection(db, 'lessons'), where('status', '==', 'published'))),
      questionBankService.getQuestions({ status: 'published' }),
    ]);

    const publishedLessons = lessonsSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Lesson));

    let totalDays = 7;
    if (upcomingExamDate) {
      const diffDays = Math.ceil((new Date(upcomingExamDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (diffDays >= 1 && diffDays <= 30) {
        totalDays = Math.min(14, Math.max(3, diffDays));
      }
    }

    const items: PersonalStudyPlanItem[] = [];
    const focusTopicsSet = new Set<string>();
    const dayNames = ['اليوم الأول', 'اليوم الثاني', 'اليوم الثالث', 'اليوم الرابع', 'اليوم الخامس', 'اليوم السادس', 'اليوم السابع'];

    const findMatchingLesson = (chapterId?: string, topic?: string, lessonId?: string) => {
      if (lessonId) {
        const exact = publishedLessons.find(l => l.id === lessonId);
        if (exact) return exact;
      }
      if (chapterId) {
        const byCh = publishedLessons.find(l => l.chapterId === chapterId);
        if (byCh) return byCh;
      }
      if (topic) {
        const byTopic = publishedLessons.find(l => l.title.includes(topic) || l.description?.includes(topic));
        if (byTopic) return byTopic;
      }
      return publishedLessons[0];
    };

    const findMatchingQuestionIds = (topic?: string, chapterId?: string) => {
      return publishedQuestions
        .filter(q => (topic && q.topic === topic) || (chapterId && q.chapterId === chapterId))
        .slice(0, 5)
        .map(q => q.id);
    };

    let itemIdx = 0;

    // Priority 1: Teacher-verified & unresolved mistakes
    unresolvedMistakes.slice(0, 6).forEach((m, idx) => {
      const dayIndex = (idx % Math.min(totalDays, 4)) + 1;
      const lesson = findMatchingLesson(m.chapterId, m.topic, m.lessonId);
      focusTopicsSet.add(m.topic);

      items.push({
        id: `plan_mistake_${++itemIdx}`,
        dayIndex,
        dateLabel: dayNames[(dayIndex - 1) % dayNames.length] || `اليوم ${dayIndex}`,
        taskType: 'mistake_fix',
        title: `معالجة خطأ: ${m.topic}`,
        description: m.teacherFeedback || m.diagnosis || 'مراجعة سبب الخطأ وإعادة حل المسألة بالخطوات الصحيحة.',
        topic: m.topic,
        chapterId: m.chapterId || lesson?.chapterId,
        lessonId: lesson?.id,
        textbookId: lesson?.textbookDocumentId,
        textbookPage: lesson?.textbookPageStart,
        questionIds: [m.questionId],
        estimatedMinutes: Math.min(dailyAvailableMinutes, m.teacherVerified ? 25 : 20),
        priority: 'high',
        completed: false,
      });
    });

    // Priority 2: Weak topics from Mastery + Textbook Reading
    analysis.weaknesses.slice(0, 5).forEach((w, idx) => {
      const dayIndex = (idx % totalDays) + 1;
      const lesson = findMatchingLesson(w.chapterId, w.topic);
      const qIds = findMatchingQuestionIds(w.topic, w.chapterId);
      focusTopicsSet.add(w.topic);

      if (lesson) {
        items.push({
          id: `plan_lesson_${++itemIdx}`,
          dayIndex,
          dateLabel: dayNames[(dayIndex - 1) % dayNames.length] || `اليوم ${dayIndex}`,
          taskType: lesson.textbookDocumentId ? 'textbook_reading' : 'lesson_review',
          title: `مراجعة موضوع "${w.topic}" (إتقانك الحالي ${w.accuracy}%)`,
          description: lesson.textbookPageStart
            ? `مراجعة درس "${lesson.title}" وصفحات الكتاب من ${lesson.textbookPageStart} إلى ${lesson.textbookPageEnd || lesson.textbookPageStart}.`
            : `مراجعة المفاهيم والأمثلة المحلولة في درس "${lesson.title}".`,
          topic: w.topic,
          chapterId: w.chapterId || lesson.chapterId,
          lessonId: lesson.id,
          textbookId: lesson.textbookDocumentId,
          textbookPage: lesson.textbookPageStart,
          questionIds: qIds,
          estimatedMinutes: Math.min(dailyAvailableMinutes, 30),
          priority: w.accuracy < 50 ? 'high' : 'medium',
          completed: false,
        });
      }

      if (qIds.length > 0) {
        const drillDay = Math.min(totalDays, dayIndex + 1);
        items.push({
          id: `plan_drill_${++itemIdx}`,
          dayIndex: drillDay,
          dateLabel: dayNames[(drillDay - 1) % dayNames.length] || `اليوم ${drillDay}`,
          taskType: 'practice_drill',
          title: `تدريب عملي على "${w.topic}"`,
          description: `حل ${qIds.length} أسئلة متدرجة لتثبيت المهارة ورفع نسبة الإتقان فوق 75%.`,
          topic: w.topic,
          chapterId: w.chapterId,
          questionIds: qIds,
          estimatedMinutes: Math.min(dailyAvailableMinutes, 20),
          priority: 'medium',
          completed: false,
        });
      }
    });

    // Priority 3: If student has no weak topics / new student, schedule core curriculum lessons & drills
    if (items.length < 3) {
      publishedLessons.slice(0, 4).forEach((lesson, idx) => {
        const dayIndex = (idx % totalDays) + 1;
        focusTopicsSet.add(lesson.title);
        items.push({
          id: `plan_core_${++itemIdx}`,
          dayIndex,
          dateLabel: dayNames[(dayIndex - 1) % dayNames.length] || `اليوم ${dayIndex}`,
          taskType: lesson.textbookDocumentId ? 'textbook_reading' : 'lesson_review',
          title: `دراسة درس: ${lesson.title}`,
          description: lesson.description || 'قراءة الدرس والأمثلة المحلولة وتدوين الملاحظات.',
          topic: lesson.title,
          chapterId: lesson.chapterId,
          lessonId: lesson.id,
          textbookId: lesson.textbookDocumentId,
          textbookPage: lesson.textbookPageStart,
          questionIds: findMatchingQuestionIds(undefined, lesson.chapterId),
          estimatedMinutes: Math.min(dailyAvailableMinutes, lesson.duration || 25),
          priority: 'medium',
          completed: false,
        });
      });
    }

    // Priority 4: Pre-exam comprehensive simulation on final day
    items.push({
      id: `plan_mock_${++itemIdx}`,
      dayIndex: totalDays,
      dateLabel: upcomingExamDate ? `قبل الامتحان (${upcomingExamTitle || 'الاختبار'})` : `اليوم ${totalDays}`,
      taskType: 'mock_exam',
      title: upcomingExamTitle ? `محاكاة شاملة قبل "${upcomingExamTitle}"` : 'امتحان تقييمي شامل لقياس الجاهزية',
      description: 'أداء اختبار مؤقت يحاكي ظروف الامتحان الحقيقي ومراجعة ملخص ما قبل الامتحان.',
      estimatedMinutes: Math.min(dailyAvailableMinutes, 45),
      priority: 'high',
      completed: false,
    });

    items.sort((a, b) => a.dayIndex - b.dayIndex);

    const nowIso = new Date().toISOString();
    const plan: PersonalStudyPlan = {
      id: studentId,
      studentId,
      dailyAvailableMinutes,
      upcomingExamDate: upcomingExamDate || '',
      upcomingExamTitle: upcomingExamTitle || '',
      focusTopics: Array.from(focusTopicsSet).slice(0, 6),
      items,
      generatedAt: nowIso,
      updatedAt: nowIso,
    };

    await setDoc(doc(db, 'studyPlans', studentId), plan);
    return plan;
  },

  async toggleStudyPlanItem(studentId: string, itemId: string): Promise<PersonalStudyPlan | null> {
    const plan = await this.getSavedStudyPlan(studentId);
    if (!plan) return null;
    const updatedItems = plan.items.map(it =>
      it.id === itemId ? { ...it, completed: !it.completed } : it
    );
    const updatedPlan: PersonalStudyPlan = {
      ...plan,
      items: updatedItems,
      updatedAt: new Date().toISOString(),
    };
    await updateDoc(doc(db, 'studyPlans', studentId), {
      items: updatedItems,
      updatedAt: updatedPlan.updatedAt,
    });
    return updatedPlan;
  },
};
