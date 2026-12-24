import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../../store/authStore';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Loader2, Trophy, Rocket, Target, Star, Medal, Flame } from 'lucide-react';
import { achievementService, ACHIEVEMENTS, StudentAchievement } from '../../services/achievementService';
import { formatSafeDate, parseSafeDate } from '../../lib/dateUtils';
import { useTranslation } from '../../i18n';

const iconMap: Record<string, any> = {
  Rocket: Rocket,
  Target: Target,
  Star: Star,
  Trophy: Trophy,
  Medal: Medal,
  Flame: Flame,
};

export function StudentAchievements() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';
  const [earned, setEarned] = useState<StudentAchievement[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!user?.uid) return;
      try {
        const data = await achievementService.getStudentAchievements(user.uid);
        setEarned(data);
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const earnedIds = new Set(earned.map(e => e.achievementId));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-6">
        <Trophy className="w-8 h-8 text-yellow-500" />
        <h1 className="text-3xl font-bold font-cairo text-slate-900">{isEn ? 'Achievements' : 'الإنجازات'}</h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {ACHIEVEMENTS.map(ach => {
          const isEarned = earnedIds.has(ach.id);
          const Icon = iconMap[ach.icon] || Trophy;
          const earnedRecord = earned.find(e => e.achievementId === ach.id);
          
          return (
            <Card key={ach.id} className={`transition-all ${isEarned ? 'border-yellow-200 bg-yellow-50/30' : 'border-slate-100 bg-slate-50 opacity-70 grayscale'}`}>
              <CardContent className="p-6 flex items-start gap-4">
                <div className={`p-4 rounded-full ${isEarned ? 'bg-yellow-100 text-yellow-600' : 'bg-slate-200 text-slate-400'}`}>
                  <Icon className="w-8 h-8" />
                </div>
                <div>
                  <h3 className={`font-bold text-lg ${isEarned ? 'text-slate-900' : 'text-slate-600'}`}>{ach.title}</h3>
                  <p className="text-sm text-slate-500 mt-1">{ach.description}</p>
                  {isEarned && parseSafeDate(earnedRecord?.earnedAt) && (
                    <p className="text-xs text-yellow-700 mt-3 font-medium bg-yellow-100/50 inline-block px-2 py-1 rounded-md">
                      {isEn ? 'Earned on' : 'تم الإنجاز في'} {formatSafeDate(earnedRecord?.earnedAt, dateLocale, '')}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
