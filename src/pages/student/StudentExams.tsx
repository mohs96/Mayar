import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { examService } from '../../services/examService';
import { Exam, Attempt } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Loader2, Play, CheckCircle, Clock, AlertCircle, Lock, CalendarClock } from 'lucide-react';
import { getStudentPersona } from '../../lib/genderPersona';
import { useTranslation, getLocalizedField } from '../../i18n';

export function StudentExams() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const dateLocale = language === 'en' ? 'en-US' : 'ar-IQ';

  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName, language),
    [user?.gender, user?.fullName, language]
  );

  useEffect(() => {
    if (!user) return;
    async function load() {
      try {
        const [eData, aData] = await Promise.all([
          examService.getExams({ status: 'published' }),
          examService.getUserAttempts(user!.uid),
        ]);
        setExams(eData);
        setAttempts(aData);
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const inProgress = attempts.filter(a => a.status === 'in_progress');
  const now = Date.now();

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold font-cairo text-slate-900">
          {t('exams.title')}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-1.5">{persona.examsSubtitle}</p>
      </div>

      {inProgress.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-warning-500" /> {t('exams.inProgressHeading')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inProgress.map((attempt) => {
              const exam = exams.find((e) => e.id === attempt.examId);
              if (!exam) return null;
              return (
                <Card key={attempt.id} className="border-warning-200 bg-warning-50/30">
                  <CardContent className="p-5 sm:p-6">
                    <div className="flex justify-between items-center gap-2 mb-2">
                      <h3 className="font-bold text-slate-900">
                        {getLocalizedField(exam.title, exam.titleEn, language)}
                      </h3>
                      <span className="text-xs px-2 py-0.5 bg-white rounded border font-bold shrink-0">
                        {t('exams.variantModel', { code: attempt.variantCode || 'A' })}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mb-4">
                      {t('exams.startedAtLabel', {
                        date: new Date(attempt.startedAt).toLocaleString(dateLocale),
                      })}
                    </p>
                    <Button
                      onClick={() => navigate(`/student/exam/${exam.id}`)}
                      className="w-full min-h-[44px] h-11 gap-2 font-bold"
                    >
                      <Play className="w-4 h-4" /> {t('exams.resumeAutoSave')}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-800">{t('exams.tabAvailable')}</h2>
        {exams.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center text-slate-500">
              {t('exams.noExamsAvailable')}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {exams.map(exam => {
              const userAttempts = attempts.filter(a => a.examId === exam.id);
              const submittedAttempts = userAttempts.filter(a => a.status === 'submitted');
              const isCompleted = submittedAttempts.length > 0;
              const bestAttempt = [...submittedAttempts].sort((a, b) => (b.percentage || 0) - (a.percentage || 0))[0];

              const notStartedYet = Boolean(exam.startAt && now < new Date(exam.startAt).getTime());
              const closedByTime = Boolean(exam.endAt && now > new Date(exam.endAt).getTime());
              const exhaustedAttempts = exam.allowRetake && exam.maxAttempts > 0 && submittedAttempts.length >= exam.maxAttempts;
              const canTake = !notStartedYet && !closedByTime && (exam.allowRetake ? !exhaustedAttempts : !isCompleted);

              return (
                <Card key={exam.id} className="hover:border-primary-300 transition-all shadow-sm">
                  <CardContent className="p-6">
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 bg-primary-50 text-primary-700 rounded-full">
                            {exam.type}
                          </span>
                          {exam.deliveryMode === 'hybrid' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-800 rounded-full">
                              {t('exams.includesPaperBadge')}
                            </span>
                          )}
                        </div>
                        <h3 className="font-bold text-slate-900 text-lg leading-tight">
                          {getLocalizedField(exam.title, exam.titleEn, language)}
                        </h3>
                      </div>
                      {isCompleted && (
                        <div className="px-3 py-1.5 rounded-xl bg-success-50 text-success-700 font-bold text-sm shrink-0">
                          {bestAttempt?.gradingStatus === 'PENDING_TEACHER'
                            ? t('exams.pendingGrading')
                            : `${bestAttempt?.percentage}%`}
                        </div>
                      )}
                    </div>

                    <p className="text-sm text-slate-500 mb-4 line-clamp-2">
                      {getLocalizedField(exam.description, exam.descriptionEn, language)}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-slate-600 mb-5 bg-slate-50 p-3 rounded-xl border border-slate-100 tabular-nums">
                      <span className="flex items-center gap-1">
                        <Clock className="w-4 h-4" /> {t('exams.durationMinutes', { count: exam.durationMinutes })}
                      </span>
                      <span>• {t('exams.questionsCount', { count: exam.questionCount })}</span>
                      <span>• {t('exams.totalMarks', { count: exam.totalMarks })}</span>
                      <span>• {t('exams.passingScore', { score: exam.passingScore })}</span>
                    </div>

                    {notStartedYet ? (
                      <Button variant="outline" className="w-full min-h-[44px] h-11 gap-2 text-amber-700 border-amber-200" disabled>
                        <CalendarClock className="w-4 h-4" />{' '}
                        {t('exams.notStartedYetBtn', {
                          date: new Date(exam.startAt!).toLocaleString(dateLocale),
                        })}
                      </Button>
                    ) : closedByTime ? (
                      <Button variant="outline" className="w-full min-h-[44px] h-11 gap-2 text-slate-500 border-slate-200" disabled>
                        <Lock className="w-4 h-4" /> {t('exams.examClosedBtn')}
                      </Button>
                    ) : canTake ? (
                      <Button
                        onClick={() => navigate(`/student/exam/${exam.id}`)}
                        className="w-full min-h-[44px] h-11 gap-2 font-bold"
                        variant={isCompleted ? 'outline' : 'primary'}
                      >
                        <Play className="w-4 h-4" />{' '}
                        {isCompleted ? t('exams.retakeExam') : t('exams.startExamNow')}
                      </Button>
                    ) : (
                      <Button variant="outline" className="w-full min-h-[44px] h-11 gap-2 text-slate-400 border-slate-200" disabled>
                        <CheckCircle className="w-4 h-4" /> {t('exams.attemptsExhaustedBtn')}
                      </Button>
                    )}

                    {isCompleted && bestAttempt && (
                      <Button
                        variant="ghost"
                        onClick={() => navigate(`/student/result/${bestAttempt.id}`)}
                        className="w-full min-h-[44px] h-11 mt-2 text-primary-600 hover:text-primary-700 font-bold"
                      >
                        {t('exams.viewResultDetailed')}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
