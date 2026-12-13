import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Loader2, TrendingUp, BookOpen, Target, Award } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getDocs, collection, query, limit } from 'firebase/firestore';
import { db } from '../../firebase/config';

export function AdminAcademicAnalytics() {
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [statsSnap, attemptsSnap, chaptersSnap, examsSnap] = await Promise.all([
          getDocs(collection(db, 'studentStats')),
          getDocs(query(collection(db, 'attempts'), limit(400))),
          getDocs(collection(db, 'chapters')),
          getDocs(collection(db, 'exams')),
        ]);

        const chaptersMap = new Map<string, string>();
        chaptersSnap.docs.forEach(d => chaptersMap.set(d.id, (d.data() as any).title || d.id));

        const examsMap = new Map<string, string>();
        examsSnap.docs.forEach(d => examsMap.set(d.id, (d.data() as any).title || d.id));

        const allStats = statsSnap.docs.map(d => d.data());
        let avgScore = 0;
        let passCount = 0;
        let totalQuestions = 0;

        const topicErrors: Record<string, number> = {};
        const topicStudents: Record<string, Set<string>> = {};

        allStats.forEach((s: any) => {
          avgScore += s.successRate || 0;
          totalQuestions += s.questionsAnswered || 0;
          if (s.successRate >= 50) passCount++;

          if (s.weakTopics) {
            Object.entries(s.weakTopics).forEach(([topic, errors]) => {
              topicErrors[topic] = (topicErrors[topic] || 0) + (errors as number);
              if (!topicStudents[topic]) topicStudents[topic] = new Set();
              topicStudents[topic].add(s.id);
            });
          }
        });

        if (allStats.length > 0) avgScore = Math.round(avgScore / allStats.length);
        const passRate = allStats.length > 0 ? Math.round((passCount / allStats.length) * 100) : 0;

        const sortedWeakTopics = Object.entries(topicErrors)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([topic, errors]) => ({
            topic,
            errors,
            students: topicStudents[topic]?.size || 0,
          }));

        const attempts = attemptsSnap.docs.map(d => d.data()).filter((a: any) => a.status === 'submitted');
        const chapterStats: Record<string, { score: number; count: number; passes: number }> = {};
        const examAgg: Record<string, { score: number; count: number; passes: number }> = {};

        attempts.forEach((a: any) => {
          if (a.chapterId) {
            if (!chapterStats[a.chapterId]) chapterStats[a.chapterId] = { score: 0, count: 0, passes: 0 };
            chapterStats[a.chapterId].score += a.percentage || 0;
            chapterStats[a.chapterId].count++;
            if (a.passed) chapterStats[a.chapterId].passes++;
          }
          if (a.examId) {
            if (!examAgg[a.examId]) examAgg[a.examId] = { score: 0, count: 0, passes: 0 };
            examAgg[a.examId].score += a.percentage || 0;
            examAgg[a.examId].count++;
            if (a.passed) examAgg[a.examId].passes++;
          }
        });

        const chapters = Object.entries(chapterStats).map(([id, stats]) => ({
          name: chaptersMap.get(id) || id,
          score: Math.round(stats.score / stats.count),
          passRate: Math.round((stats.passes / stats.count) * 100),
          attempts: stats.count,
        }));

        const examComparisons = Object.entries(examAgg).map(([examId, stats]) => ({
          examId,
          title: examsMap.get(examId) || examId,
          attempts: stats.count,
          avgPercentage: Math.round(stats.score / stats.count),
          passRate: Math.round((stats.passes / stats.count) * 100),
        }));

        setData({
          avgScore,
          passRate,
          totalStudents: allStats.length,
          avgQuestions: allStats.length > 0 ? Math.round(totalQuestions / allStats.length) : 0,
          weakTopics: sortedWeakTopics,
          chapters,
          examComparisons,
        });
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">الأداء الأكاديمي</h1>
        <p className="text-slate-600 mt-1">تحليل أداء الطلاب الشامل ومقارنة نتائج الامتحانات ومستويات الإتقان للمنهج.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard title="متوسط نسبة النجاح" value={`${data?.avgScore}%`} icon={<Target className="w-6 h-6 text-primary-600" />} bg="bg-primary-50" />
        <MetricCard title="نسبة الطلاب الناجحين" value={`${data?.passRate}%`} icon={<Award className="w-6 h-6 text-success-600" />} bg="bg-success-50" />
        <MetricCard title="نسبة تحتاج تقوية" value={`${data?.totalStudents > 0 ? 100 - (data?.passRate || 100) : 0}%`} icon={<TrendingUp className="w-6 h-6 text-danger-600 rotate-180" />} bg="bg-danger-50" />
        <MetricCard title="متوسط الأسئلة المحلولة" value={`${data?.avgQuestions}`} icon={<BookOpen className="w-6 h-6 text-indigo-600" />} bg="bg-indigo-50" />
      </div>

      <Card>
        <CardHeader><CardTitle>أداء الفصول الدراسية (حسب الامتحانات الفعلية)</CardTitle></CardHeader>
        <CardContent>
          {data?.chapters?.length === 0 ? (
            <p className="text-center text-slate-500 py-10">لا توجد بيانات امتحانات كافية للفصول.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.chapters} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} />
                  <Bar dataKey="score" name="متوسط الدرجة" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  <Bar dataKey="passRate" name="نسبة النجاح" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-danger-700">أكثر المواضيع التي تحتاج تحسين</CardTitle>
            <CardDescription>المواضيع ذات التكرار الأعلى للأخطاء</CardDescription>
          </CardHeader>
          <CardContent>
            {data?.weakTopics?.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد أخطاء مسجلة بعد.</p>
            ) : (
              <div className="space-y-3">
                {data?.weakTopics?.map((t: any, i: number) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-danger-50 border border-danger-100">
                    <div>
                      <h4 className="font-bold text-slate-800">{t.topic}</h4>
                      <p className="text-xs text-slate-500">{t.students} طالب</p>
                    </div>
                    <div className="text-center">
                      <span className="text-xl font-black text-danger-700">{t.errors}</span>
                      <p className="text-[11px] text-danger-600 font-medium">خطأ مسجل</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>مقارنة أداء الامتحانات المنشورة</CardTitle>
            <CardDescription>متوسط الدرجات ونسبة الاجتياز لكل امتحان</CardDescription>
          </CardHeader>
          <CardContent>
            {data?.examComparisons?.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد تسليمات امتحانات بعد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="p-2.5">الامتحان</th>
                      <th className="p-2.5 text-center">التسليمات</th>
                      <th className="p-2.5 text-center">المتوسط</th>
                      <th className="p-2.5 text-center">النجاح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.examComparisons.map((ex: any) => (
                      <tr key={ex.examId}>
                        <td className="p-2.5 font-bold text-slate-800">{ex.title}</td>
                        <td className="p-2.5 text-center">{ex.attempts}</td>
                        <td className="p-2.5 text-center font-bold text-primary-700">{ex.avgPercentage}%</td>
                        <td className="p-2.5 text-center font-bold text-emerald-700">{ex.passRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function MetricCard({ title, value, icon, bg }: { title: string; value: string | number; icon: React.ReactNode; bg: string }) {
  return (
    <Card>
      <CardContent className="p-4 flex flex-col justify-between h-full">
        <div className="flex justify-between items-start mb-4">
          <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center shrink-0`}>{icon}</div>
        </div>
        <div>
          <h3 className="text-2xl font-black text-slate-900">{value}</h3>
          <p className="text-sm font-medium text-slate-500 mt-1">{title}</p>
        </div>
      </CardContent>
    </Card>
  );
}
