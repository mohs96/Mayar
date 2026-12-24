import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { curriculumService } from '../../services/curriculumService';
import { progressService } from '../../services/progressService';
import { Chapter, Unit, StudentProgress } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { BookOpen, PlayCircle, Loader2, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card';
import { useTranslation, getLocalizedField } from '../../i18n';

export function ChapterView() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuthStore();
  const { t, language } = useTranslation();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [progress, setProgress] = useState<StudentProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!user || !id) return;
      try {
        const [loadedChapter, loadedUnits, loadedProgress] = await Promise.all([
          curriculumService.getChapter(id),
          curriculumService.getUnits(id, false),
          progressService.getStudentProgress(user.uid)
        ]);
        
        setChapter(loadedChapter);
        setUnits(loadedUnits);
        setProgress(loadedProgress.filter(p => p.chapterId === id));
      } catch (error) {
        console.error("Error loading chapter:", error);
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

  if (!chapter) {
    return (
      <div className="text-center py-20">
        <h2 className="text-2xl font-bold font-cairo text-slate-700">
          {t('curriculum.chapterNotFound')}
        </h2>
        <Link to="/student/curriculum" className="text-primary-600 hover:underline mt-4 inline-block">
          {t('curriculum.backToCurriculum')}
        </Link>
      </div>
    );
  }

  const chapterTitle = getLocalizedField(chapter.title, chapter.titleEn, language);
  const chapterDesc = getLocalizedField(chapter.description, chapter.descriptionEn, language);

  return (
    <div className="space-y-8">
      <div>
        <Link to="/student/curriculum" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-primary-600 mb-4 transition-colors">
          <ArrowRight className="w-4 h-4 ltr:rotate-180" />
          {t('curriculum.backToCurriculum')}
        </Link>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-primary-100 text-primary-600 rounded-2xl flex items-center justify-center shrink-0">
            <BookOpen className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-3xl font-bold font-cairo text-slate-900">{chapterTitle}</h1>
            <p className="text-slate-600 mt-2">{chapterDesc}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {units.length === 0 ? (
          <div className="col-span-full p-8 text-center bg-slate-50 border border-slate-100 rounded-xl">
            <p className="text-slate-500 font-medium">{t('curriculum.noUnitsYet')}</p>
          </div>
        ) : (
          units.map((unit) => {
            const unitProgress = progress.filter(p => p.unitId === unit.id);
            const completedLessons = unitProgress.filter(p => p.status === 'completed').length;
            const unitTitle = getLocalizedField(unit.title, unit.titleEn, language);
            const unitDesc = getLocalizedField(unit.description, unit.descriptionEn, language);
            
            return (
              <Link key={unit.id} to={`/student/unit/${unit.id}`} className="block group">
                <Card className="h-full transition-all duration-200 hover:shadow-md hover:border-primary-200">
                  <CardContent className="p-6">
                    <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-primary-50 group-hover:text-primary-600 transition-colors mb-4">
                      <PlayCircle className="w-6 h-6" />
                    </div>
                    <h3 className="text-lg font-bold font-cairo text-slate-900 mb-2 group-hover:text-primary-700 transition-colors">{unitTitle}</h3>
                    <p className="text-sm text-slate-500 line-clamp-2 mb-4">{unitDesc}</p>
                    {completedLessons > 0 && (
                      <div className="text-xs font-medium text-success-600 bg-success-50 px-2 py-1 rounded-md inline-block tabular-nums">
                        {t('curriculum.completed')}: {completedLessons}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </Link>
            )
          })
        )}
      </div>
    </div>
  );
}
