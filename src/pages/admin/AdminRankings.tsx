import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, Trophy, Medal, Star, TrendingUp } from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';

export function AdminRankings() {
  const [stats, setStats] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sortBy, setSortBy] = useState<'score' | 'questions'>('score');

  useEffect(() => {
    async function load() {
      try {
        const res = await analyticsService.getStudentRankings();
        // Calculate a composite score for each student if not exists
        const processed = res.map((s: any) => {
          const score = (s.successRate || 0) * 0.7 + (Math.min(s.questionsAnswered || 0, 1000) / 1000) * 30; // 70% success, 30% volume
          return { ...s, compositeScore: Math.round(score) };
        });
        setStats(processed);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const sortedStats = [...stats].sort((a, b) => {
    if (sortBy === 'score') return (b.compositeScore || 0) - (a.compositeScore || 0);
    return (b.questionsAnswered || 0) - (a.questionsAnswered || 0);
  }).slice(0, 50); // Top 50

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">ترتيب الطلاب</h1>
          <p className="text-slate-600 mt-1">لوحة الشرف وتصنيف الطلاب حسب الأداء الأكاديمي والنشاط.</p>
        </div>
        <div className="flex bg-slate-100 p-1 rounded-lg">
          <button 
            onClick={() => setSortBy('score')}
            className={`px-4 py-2 text-sm font-bold rounded-md transition-colors ${sortBy === 'score' ? 'bg-white text-primary-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            حسب النقاط
          </button>
          <button 
            onClick={() => setSortBy('questions')}
            className={`px-4 py-2 text-sm font-bold rounded-md transition-colors ${sortBy === 'questions' ? 'bg-white text-primary-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            حسب الجهد (الأسئلة)
          </button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 font-bold text-slate-700 w-24 text-center">المركز</th>
                  <th className="p-4 font-bold text-slate-700">رقم الطالب</th>
                  <th className="p-4 font-bold text-slate-700 text-center">نقاط مِعيار</th>
                  <th className="p-4 font-bold text-slate-700 text-center">نسبة النجاح</th>
                  <th className="p-4 font-bold text-slate-700 text-center">الأسئلة المحلولة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedStats.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-500">لا توجد بيانات كافية للترتيب.</td></tr>
                ) : sortedStats.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="p-4 text-center">
                      {idx === 0 ? <Trophy className="w-6 h-6 text-yellow-500 mx-auto" /> : 
                       idx === 1 ? <Medal className="w-6 h-6 text-slate-400 mx-auto" /> : 
                       idx === 2 ? <Medal className="w-6 h-6 text-amber-600 mx-auto" /> : 
                       <span className="font-bold text-slate-400">#{idx + 1}</span>}
                    </td>
                    <td className="p-4 font-bold text-slate-800 font-mono">
                      {s.id}
                    </td>
                    <td className="p-4 text-center">
                      <span className="px-3 py-1 bg-primary-50 text-primary-700 font-bold rounded-full flex items-center justify-center gap-1 w-fit mx-auto">
                        <Star className="w-4 h-4" /> {s.compositeScore}
                      </span>
                    </td>
                    <td className="p-4 text-center font-bold text-slate-700">
                      {s.successRate || 0}%
                    </td>
                    <td className="p-4 text-center text-slate-600">
                      {s.questionsAnswered || 0} سؤال
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
