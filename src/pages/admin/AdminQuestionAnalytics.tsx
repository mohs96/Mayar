import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, HelpCircle, CheckSquare, ShieldAlert, Archive, Edit } from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';

interface HardQuestionStat {
  questionId: string;
  questionText: string;
  topic: string;
  attemptsCount: number;
  wrongCount: number;
  errorRate: number;
}

export function AdminQuestionAnalytics() {
  const [data, setData] = useState<any>(null);
  const [hardestQuestions, setHardestQuestions] = useState<HardQuestionStat[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [res, qAttemptsSnap, qBankSnap] = await Promise.all([
          analyticsService.getQuestionAnalytics(),
          getDocs(collection(db, 'questionAttempts')),
          getDocs(collection(db, 'questionBank')),
        ]);
        setData(res);

        const qMap = new Map<string, any>();
        qBankSnap.docs.forEach(d => qMap.set(d.id, d.data()));

        const agg = new Map<string, { attempts: number; wrong: number }>();
        qAttemptsSnap.docs.forEach(d => {
          const a = d.data() as any;
          if (!a.questionId) return;
          const prev = agg.get(a.questionId) || { attempts: 0, wrong: 0 };
          prev.attempts += 1;
          if (a.isCorrect === false) prev.wrong += 1;
          agg.set(a.questionId, prev);
        });

        const ranked: HardQuestionStat[] = Array.from(agg.entries())
          .filter(([, val]) => val.attempts > 0 && val.wrong > 0)
          .map(([questionId, val]) => {
            const q = qMap.get(questionId);
            return {
              questionId,
              questionText: q?.questionText || `سؤال (${questionId})`,
              topic: q?.topic || 'عام',
              attemptsCount: val.attempts,
              wrongCount: val.wrong,
              errorRate: Math.round((val.wrong / val.attempts) * 100),
            };
          })
          .sort((a, b) => b.errorRate - a.errorRate || b.wrongCount - a.wrongCount)
          .slice(0, 10);

        setHardestQuestions(ranked);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const pieData = [
    { name: 'الوزارية', value: data?.ministerial || 0 },
    { name: 'غير الوزارية', value: data?.nonMinisterial || 0 },
  ];
  
  const statusData = [
    { name: 'منشور', value: data?.published || 0 },
    { name: 'مسودة', value: data?.draft || 0 },
    { name: 'مؤرشف', value: data?.archived || 0 },
  ];

  const COLORS = ['#f59e0b', '#3b82f6', '#10b981', '#64748b'];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">تحليلات الأسئلة</h1>
        <p className="text-slate-600 mt-1">نظرة شاملة على بنك الأسئلة وتصنيفاتها ونسب الخطأ الفعلية.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <MetricCard title="إجمالي الأسئلة" value={data?.total ?? 0} icon={<HelpCircle className="w-6 h-6 text-primary-600" />} bg="bg-primary-50" />
        <MetricCard title="المنشورة" value={data?.published ?? 0} icon={<CheckSquare className="w-6 h-6 text-success-600" />} bg="bg-success-50" />
        <MetricCard title="المسودات" value={data?.draft ?? 0} icon={<Edit className="w-6 h-6 text-amber-600" />} bg="bg-amber-50" />
        <MetricCard title="المؤرشفة" value={data?.archived ?? 0} icon={<Archive className="w-6 h-6 text-slate-600" />} bg="bg-slate-50" />
        <MetricCard title="الوزارية" value={data?.ministerial ?? 0} icon={<ShieldAlert className="w-6 h-6 text-purple-600" />} bg="bg-purple-50" />
        <MetricCard title="غير الوزارية" value={data?.nonMinisterial ?? 0} icon={<HelpCircle className="w-6 h-6 text-indigo-600" />} bg="bg-indigo-50" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>الأسئلة حسب النوع</CardTitle></CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                    {pieData.map((entry, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>الأسئلة حسب الحالة</CardTitle></CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={statusData} innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                    {statusData.map((entry, index) => <Cell key={`cell-${index}`} fill={COLORS[(index + 2) % COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>أصعب الأسئلة (أعلى نسبة خطأ)</CardTitle></CardHeader>
        <CardContent>
          {hardestQuestions.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              لا توجد محاولات مسجلة تحتوي على إجابات خاطئة بعد. ستظهر أصعب الأسئلة تلقائياً عند توفر بيانات حلول الطلاب.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3 font-bold">السؤال</th>
                    <th className="p-3 font-bold">الموضوع</th>
                    <th className="p-3 font-bold">المحاولات</th>
                    <th className="p-3 font-bold">الأخطاء</th>
                    <th className="p-3 font-bold">نسبة الخطأ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hardestQuestions.map((hq) => (
                    <tr key={hq.questionId} className="hover:bg-slate-50">
                      <td className="p-3 max-w-md truncate font-medium text-slate-800">
                        <Link to={`/admin/questions/edit/${hq.questionId}`} className="hover:text-primary-600">
                          {hq.questionText}
                        </Link>
                      </td>
                      <td className="p-3 text-slate-600">{hq.topic}</td>
                      <td className="p-3 font-mono">{hq.attemptsCount}</td>
                      <td className="p-3 font-mono text-danger-600 font-bold">{hq.wrongCount}</td>
                      <td className="p-3">
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-danger-50 text-danger-700">
                          {hq.errorRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MetricCard({ title, value, icon, bg }: { title: string, value: string | number, icon: React.ReactNode, bg: string }) {
  return (
    <Card>
      <CardContent className="p-4 flex flex-col justify-between h-full">
        <div className="flex justify-between items-start mb-4">
          <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center shrink-0`}>
            {icon}
          </div>
        </div>
        <div>
          <h3 className="text-2xl font-black text-slate-900">{value}</h3>
          <p className="text-sm font-medium text-slate-500 mt-1">{title}</p>
        </div>
      </CardContent>
    </Card>
  );
}
