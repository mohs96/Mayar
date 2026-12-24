import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '../../components/ui/Card';
import { BookOpen, PlayCircle, Loader2 } from 'lucide-react';
import { curriculumService } from '../../services/curriculumService';
import { progressService } from '../../services/progressService';
import { Chapter, Unit, StudentProgress } from '../../types';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { getStudentPersona } from '../../lib/genderPersona';
import { useTranslation, getLocalizedField } from '../../i18n';

export function Curriculum() {
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
  const [chapters, setChapters] = useState<(Chapter & { unitsList?: Unit[] })[]>([]);
  const [progress, setProgress] = useState<StudentProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const persona = useMemo(
    () => getStudentPersona(user?.gender, user?.fullName, language),
    [user?.gender, user?.fullName, language]
  );

  useEffect(() => {
    async function load() {
      if (!user) return;
      try {
        const [fetchedChapters, loadedProgress] = await Promise.all([
          curriculumService.getChapters(),
          progressService.getStudentProgress(user.uid)
        ]);
        
        // Fetch units for each chapter (for display purposes)
        const chaptersWithUnits = await Promise.all(
          fetchedChapters.map(async (ch) => {
            const unitsList = await curriculumService.getUnits(ch.id);
            return { ...ch, unitsList };
          })
        );
        
        setChapters(chaptersWithUnits);
        setProgress(loadedProgress);
      } catch (error) {
        console.error("Failed to load curriculum", error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  // Fallback if empty
  if (chapters.length === 0) {
    return (
      <div className="text-center py-20">
        <BookOpen className="w-16 h-16 text-slate-300 mx-auto mb-4" />
        <h2 className="text-2xl font-bold font-cairo text-slate-700">
          {t('curriculum.noChaptersYet')}
        </h2>
        <p className="text-slate-500 mt-2">{t('curriculum.noChaptersDesc')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold font-cairo text-slate-900">
          {persona.curriculumTitle}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-1.5">{persona.curriculumSubtitle}</p>
      </div>

      <div className="space-y-5 sm:space-y-6">
        {chapters.map((chapter) => {
          const chapterProgressList = progress.filter((p) => p.chapterId === chapter.id);
          const completedLessons = chapterProgressList.filter(
            (p) => p.status === 'completed'
          ).length;
          const progressPercent =
            chapterProgressList.length > 0
              ? Math.round((completedLessons / Math.max(chapterProgressList.length, 1)) * 100)
              : 0;
          const chapterTitle = getLocalizedField(chapter.title, chapter.titleEn, language);
          const chapterDesc = getLocalizedField(chapter.description, chapter.descriptionEn, language);

          return (
            <Card
              key={chapter.id}
              className="overflow-hidden transition-all duration-300 hover:border-primary-300"
            >
              <CardContent className="p-0">
                <Link to={`/student/chapter/${chapter.id}`} className="block">
                  <div className="p-5 sm:p-6 md:p-8 flex flex-col md:flex-row gap-4 sm:gap-6 items-start md:items-center justify-between border-b border-slate-100 hover:bg-slate-50 transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center shrink-0">
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <h2 className="text-lg sm:text-2xl font-bold font-cairo text-slate-900">
                          {chapterTitle}
                        </h2>
                      </div>
                      <p className="text-sm text-slate-600 ms-0 sm:ms-13">{chapterDesc}</p>
                    </div>

                    <div className="flex items-center gap-6 w-full md:w-auto ms-0 sm:ms-13 md:ms-0">
                      <div className="flex flex-col gap-2 flex-1 md:flex-initial min-w-[150px]">
                        <div className="flex justify-between text-xs sm:text-sm font-medium">
                          <span className="text-slate-700">{t('curriculum.progressLabel')}</span>
                          <span
                            className={
                              progressPercent > 0
                                ? 'text-primary-600 font-bold tabular-nums'
                                : 'text-slate-400 tabular-nums'
                            }
                          >
                            {progressPercent}%
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary-500 rounded-full transition-all duration-500"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </Link>

                {chapter.unitsList && chapter.unitsList.length > 0 && (
                  <div className="bg-slate-50/50 p-4 sm:p-6 md:px-8">
                    <h4 className="font-semibold text-sm text-slate-800 mb-3 font-cairo">
                      {t('curriculum.units')}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {chapter.unitsList.map((unit) => {
                        const unitCompletedLessons = progress.filter(
                          (p) => p.unitId === unit.id && p.status === 'completed'
                        ).length;
                        const unitTitle = getLocalizedField(unit.title, unit.titleEn, language);
                        return (
                          <Link
                            to={`/student/unit/${unit.id}`}
                            key={unit.id}
                            className="flex items-center justify-between min-h-[48px] p-3.5 rounded-xl bg-white border border-slate-100 shadow-sm hover:border-primary-200 hover:shadow-md transition-all cursor-pointer group"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <PlayCircle className="w-5 h-5 text-slate-400 group-hover:text-primary-500 shrink-0 transition-colors" />
                              <span className="text-sm font-medium text-slate-700 group-hover:text-primary-700 transition-colors truncate">
                                {unitTitle}
                              </span>
                            </div>
                            {unitCompletedLessons > 0 && (
                              <span className="text-xs font-medium px-2 py-1 bg-success-50 text-success-600 rounded-md shrink-0 tabular-nums">
                                {t('curriculum.completed')}: {unitCompletedLessons}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
