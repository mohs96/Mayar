import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { curriculumService } from '../../services/curriculumService';
import { progressService } from '../../services/progressService';
import { Unit, Lesson, StudentProgress } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { PlayCircle, Loader2, ArrowRight, CheckCircle, Clock } from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card';
import { cn } from '../../components/ui/Button';
import { useTranslation, getLocalizedField } from '../../i18n';

export function UnitView() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
  const [unit, setUnit] = useState<Unit | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [progress, setProgress] = useState<StudentProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!user || !id) return;
      try {
        const [loadedUnit, loadedLessons, loadedProgress] = await Promise.all([
          curriculumService.getUnit(id),
          curriculumService.getLessons(id, false),
          progressService.getStudentProgress(user.uid)
        ]);
        
        setUnit(loadedUnit);
        setLessons(loadedLessons);
        setProgress(loadedProgress.filter(p => p.unitId === id));
      } catch (error) {
        console.error("Error loading unit:", error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user, id]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  if (!unit) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold font-cairo text-slate-700">
          {t('curriculum.unitNotFound')}
        </h2>
        <Link to="/student/curriculum" className="text-primary-600 hover:underline mt-4 inline-block">
          {t('curriculum.backToCurriculum')}
        </Link>
      </div>
    );
  }

  const unitTitle = getLocalizedField(unit.title, unit.titleEn, language);
  const unitDesc = getLocalizedField(unit.description, unit.descriptionEn, language);

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      <div>
        <Link to={`/student/chapter/${unit.chapterId}`} className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-primary-600 mb-4 transition-colors min-h-[36px]">
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          {t('curriculum.backToCurriculum')}
        </Link>
        <div className="flex items-start sm:items-center gap-3.5 sm:gap-4">
          <div className="w-12 h-12 sm:w-16 sm:h-16 bg-primary-100 text-primary-600 rounded-2xl flex items-center justify-center shrink-0">
            <PlayCircle className="w-6 h-6 sm:w-8 sm:h-8" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900 break-words">{unitTitle}</h1>
            <p className="text-sm sm:text-base text-slate-600 mt-1 sm:mt-2">{unitDesc}</p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="text-lg sm:text-xl font-bold font-cairo text-slate-800">
          {t('curriculum.lessons')}
        </h3>
        {lessons.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 border border-slate-100 rounded-xl">
            <p className="text-slate-500 font-medium">{t('curriculum.noLessonsInUnit')}</p>
          </div>
        ) : (
          <div className="grid gap-3.5 sm:gap-4">
            {lessons.map((lesson) => {
              const lessonProgress = progress.find(p => p.lessonId === lesson.id);
              const isCompleted = lessonProgress?.status === 'completed';
              const isInProgress = lessonProgress?.status === 'in_progress';
              const lessonTitle = getLocalizedField(lesson.title, lesson.titleEn, language);
              
              return (
                <Link key={lesson.id} to={`/student/lesson/${lesson.id}`} className="block group">
                  <Card className={cn(
                    "transition-all duration-200",
                    isCompleted ? "border-success-200 hover:border-success-300 bg-success-50/30" :
                    isInProgress ? "border-primary-200 hover:border-primary-300 bg-primary-50/30" :
                    "border-slate-200 hover:border-slate-300 hover:shadow-sm"
                  )}>
                    <CardContent className="p-4 sm:p-6 flex items-center justify-between gap-3 sm:gap-4">
                      <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                        <div className={cn(
                          "w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shrink-0 transition-colors",
                          isCompleted ? "bg-success-100 text-success-600" :
                          isInProgress ? "bg-primary-100 text-primary-600" :
                          "bg-slate-100 text-slate-400 group-hover:bg-slate-200"
                        )}>
                          {isCompleted ? <CheckCircle className="w-5 h-5 sm:w-6 sm:h-6" /> : <PlayCircle className="w-5 h-5 sm:w-6 sm:h-6 ms-0.5" />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-primary-700 transition-colors break-words">{lessonTitle}</h4>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs sm:text-sm text-slate-500">
                            <span className="flex items-center gap-1 tabular-nums">
                              <Clock className="w-4 h-4 shrink-0" />
                              {t('curriculum.minutesShort', { count: lesson.duration })}
                            </span>
                            {isCompleted && (
                              <span className="text-success-700 font-bold">{t('curriculum.completed')}</span>
                            )}
                            {isInProgress && (
                              <span className="text-primary-700 font-bold">{t('curriculum.inProgress')}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </div>
  );
}
