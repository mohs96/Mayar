import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { useTranslation } from '../../i18n';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  Loader2,
  Calendar,
  CheckCircle,
  Circle,
  BookOpen,
  AlertCircle,
  Sparkles,
  Clock,
  FileText,
} from 'lucide-react';
import { masteryService, TopicMastery } from '../../services/masteryService';
import { recommendationService } from '../../services/recommendationService';
import { PersonalStudyPlan, PersonalStudyPlanItem } from '../../types';

export function StudentStudyPlan() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [savedPlan, setSavedPlan] = useState<PersonalStudyPlan | null>(null);
  const [dailyPlan, setDailyPlan] = useState<any>(null);
  const [weakTopics, setWeakTopics] = useState<TopicMastery[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dailyMinutes, setDailyMinutes] = useState<number>(60);
  const [examDate, setExamDate] = useState<string>('');
  const [examTitle, setExamTitle] = useState<string>('');

  const uid = user?.uid || user?.id || '';

  useEffect(() => {
    async function load() {
      if (!uid) return;
      try {
        const [existingPlan, quickDaily, weak] = await Promise.all([
          recommendationService.getSavedStudyPlan(uid),
          recommendationService.getDailyStudyPlan(uid, []),
          masteryService.getWeakTopics(uid),
        ]);
        if (existingPlan) {
          setSavedPlan(existingPlan);
          setDailyMinutes(existingPlan.dailyAvailableMinutes || 60);
          setExamDate(existingPlan.upcomingExamDate || '');
          setExamTitle(existingPlan.upcomingExamTitle || '');
        }
        setDailyPlan(quickDaily);
        setWeakTopics(weak);
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [uid]);

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const plan = await recommendationService.generatePersonalizedStudyPlan({
        studentId: uid,
        dailyAvailableMinutes: Number(dailyMinutes || 60),
        upcomingExamDate: examDate || undefined,
        upcomingExamTitle: examTitle || undefined,
      });
      setSavedPlan(plan);
    } catch (err: any) {
      setErrorMsg(err?.message || (isEn ? 'Could not generate study plan' : 'تعذر توليد الخطة الدراسية'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleToggleItem = async (itemId: string) => {
    if (!uid) return;
    const updated = await recommendationService.toggleStudyPlanItem(uid, itemId);
    if (updated) setSavedPlan(updated);
  };

  const getItemRoute = (item: PersonalStudyPlanItem): { to: string; label: string } => {
    if (item.taskType === 'textbook_reading' && item.textbookId) {
      return {
        to: `/student/textbooks/${item.textbookId}${item.textbookPage ? `?page=${item.textbookPage}` : ''}`,
        label: isEn
          ? `Open textbook${item.textbookPage ? ` (p. ${item.textbookPage})` : ''}`
          : `فتح الكتاب ${item.textbookPage ? `(صفحة ${item.textbookPage})` : ''}`,
      };
    }
    if (item.taskType === 'mistake_fix') {
      return {
        to: item.questionIds?.[0] ? `/student/question/${item.questionIds[0]}` : '/student/mistakes',
        label: isEn ? 'Fix mistake & retry' : 'إصلاح الخطأ وإعادة الحل',
      };
    }
    if (item.taskType === 'practice_drill') {
      return {
        to: item.questionIds?.[0] ? `/student/question/${item.questionIds[0]}` : '/student/questions',
        label: isEn ? 'Start practice drill' : 'ابدأ التمرين العملي',
      };
    }
    if (item.taskType === 'mock_exam') {
      return { to: '/student/exams', label: isEn ? 'Go to exams' : 'الانتقال للامتحانات' };
    }
    if (item.lessonId) {
      return { to: `/student/lesson/${item.lessonId}`, label: isEn ? 'Open lesson' : 'فتح الدرس' };
    }
    return { to: '/student/curriculum', label: isEn ? 'Browse curriculum' : 'استعراض المنهج' };
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const completedCount = savedPlan ? savedPlan.items.filter(i => i.completed).length : 0;
  const totalCount = savedPlan?.items.length || 0;
  const completionPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-6 pb-20 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Calendar className="w-7 h-7 sm:w-8 sm:h-8 text-primary-600 shrink-0 mt-1 sm:mt-0" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900">
              {isEn ? 'Personal Study Plan' : 'الخطة الدراسية المخصصة'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {isEn
                ? 'A smart plan built around your real mistakes, mastery rate, daily time, and upcoming exam.'
                : 'خطة ذكية مبنية على أخطائك الحقيقية، نسبة الإتقان، وقتك اليومي، وموعد امتحانك القادم.'}
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline shrink-0">
            {isEn ? 'Close' : 'إغلاق'}
          </button>
        </div>
      )}

      {/* Generator Form */}
      <Card className="border-primary-200 bg-primary-50/40">
        <CardContent className="p-4 sm:p-6">
          <form onSubmit={handleGeneratePlan} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isEn ? 'Daily available study time' : 'وقتك المتاح يومياً للدراسة'}
              </label>
              <select
                value={dailyMinutes}
                onChange={e => setDailyMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] h-11 px-3 rounded-xl border border-slate-200 bg-white text-base sm:text-sm"
              >
                <option value={30}>{isEn ? '30 min / day' : '30 دقيقة يومياً'}</option>
                <option value={45}>{isEn ? '45 min / day' : '45 دقيقة يومياً'}</option>
                <option value={60}>{isEn ? '1 hour / day' : 'ساعة واحدة يومياً'}</option>
                <option value={90}>{isEn ? '1.5 hours / day' : 'ساعة ونصف يومياً'}</option>
                <option value={120}>{isEn ? '2 hours / day' : 'ساعتان يومياً'}</option>
              </select>
            </div>
            <Input
              label={isEn ? 'Upcoming exam name (optional)' : 'اسم الامتحان القادم (اختياري)'}
              value={examTitle}
              onChange={e => setExamTitle(e.target.value)}
              placeholder={isEn ? 'e.g. Midterm Exam' : 'مثال: امتحان نصف السنة'}
              className="min-h-[44px] h-11 text-base sm:text-sm"
            />
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isEn ? 'Upcoming exam date (optional)' : 'تاريخ الامتحان القادم (اختياري)'}
              </label>
              <input
                type="date"
                value={examDate}
                onChange={e => setExamDate(e.target.value)}
                className="w-full min-h-[44px] h-11 px-3 rounded-xl border border-slate-200 bg-white text-base sm:text-sm"
              />
            </div>
            <Button type="submit" disabled={isGenerating} className="min-h-[44px] h-11 gap-2 w-full">
              {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {savedPlan ? (isEn ? 'Refresh study plan' : 'تحديث الخطة المخصصة') : (isEn ? 'Build my plan' : 'بناء خطتي الآن')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          {savedPlan ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100">
                <div className="min-w-0">
                  <CardTitle className="text-base sm:text-lg">
                    {isEn
                      ? `Custom task schedule (${completedCount}/${totalCount} done — ${completionPct}%)`
                      : `جدول المهام المخصص (${completedCount}/${totalCount} منجز — ${completionPct}%)`}
                  </CardTitle>
                  {savedPlan.focusTopics.length > 0 && (
                    <p className="text-xs text-slate-500 mt-1 break-words">
                      {isEn ? 'Focus topics:' : 'مواضيع التركيز:'} {savedPlan.focusTopics.join(' • ')}
                    </p>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-3.5 sm:p-5 space-y-3">
                {savedPlan.items.map(item => {
                  const route = getItemRoute(item);
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 sm:p-4 rounded-xl border flex items-start gap-3 sm:gap-4 transition-all min-w-0 ${
                        item.completed ? 'bg-emerald-50/40 border-emerald-200 opacity-80' : 'bg-white border-slate-200'
                      }`}
                    >
                      <button type="button" onClick={() => handleToggleItem(item.id)} aria-label={isEn ? 'Toggle task status' : 'تبديل حالة المهمة'} className="min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0">
                        {item.completed ? (
                          <CheckCircle className="w-6 h-6 text-emerald-600" />
                        ) : (
                          <Circle className="w-6 h-6 text-slate-300 hover:text-primary-600" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {item.dateLabel}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                              item.priority === 'high' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.priority === 'high'
                              ? isEn ? 'Top priority' : 'أولوية قصوى'
                              : isEn ? 'Review & reinforce' : 'مراجعة وتثبيت'}
                          </span>
                          <span className="text-xs text-slate-500 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" /> {item.estimatedMinutes} {isEn ? 'min' : 'دقيقة'}
                          </span>
                        </div>
                        <h3 className={`font-bold text-sm sm:text-base text-slate-900 break-words ${item.completed ? 'line-through' : ''}`}>{item.title}</h3>
                        <p className="text-xs sm:text-sm text-slate-600 mt-1 break-words">{item.description}</p>
                        <div className="mt-3">
                          <Link to={route.to}>
                            <Button size="sm" variant="outline" className="min-h-[38px] gap-1.5 text-xs">
                              {item.taskType === 'textbook_reading' ? <FileText className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                              {route.label}
                            </Button>
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : (
            <Card className="border-slate-200">
              <CardHeader><CardTitle>{isEn ? "Today's quick recommendation" : 'توصية اليوم السريعة'}</CardTitle></CardHeader>
              <CardContent className="p-6 space-y-4">
                <p className="text-slate-700 leading-relaxed">{dailyPlan?.message}</p>
                {dailyPlan?.lesson && (
                  <Link to={`/student/lesson/${dailyPlan.lesson.id}`}>
                    <Button className="gap-2">
                      <BookOpen className="w-4 h-4" /> {isEn ? 'Review lesson:' : 'مراجعة درس:'} {dailyPlan.lesson.title}
                    </Button>
                  </Link>
                )}
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Click "Build my plan" above to create a multi-day schedule tied to your textbooks and mistakes.'
                    : 'اضغط "بناء خطتي الآن" أعلاه لإنشاء خطة متعددة الأيام مرتبطة بكتابك الرقمي وأخطائك.'}
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="lg:col-span-1 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-danger-500" />
                {isEn ? 'Priority topics' : 'المواضيع ذات الأولوية'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {weakTopics.length > 0 ? (
                <div className="space-y-3">
                  {weakTopics.slice(0, 6).map((t, i) => (
                    <div key={i} className="flex justify-between items-center p-3 bg-danger-50 rounded-lg border border-danger-100">
                      <span className="font-bold text-slate-800 text-sm">{t.topic}</span>
                      <span className="text-xs bg-white text-danger-700 px-2 py-1 rounded font-bold border border-danger-200">
                        {Math.round(t.accuracy)}%
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-center text-slate-500 py-6 text-sm">
                  {isEn ? 'Your mastery is balanced! Keep practicing ministerial questions.' : 'مستواك متوازن حالياً! واصل التدريب على الأسئلة الوزارية.'}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
