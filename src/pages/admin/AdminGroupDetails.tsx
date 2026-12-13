import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { studentService } from '../../services/studentService';
import { StudentGroup, Student } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, ArrowRight, Users, Target, Activity, GraduationCap } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { formatSafeDate } from '../../lib/dateUtils';

export function AdminGroupDetails() {
  const { id } = useParams<{ id: string }>();
  const [group, setGroup] = useState<StudentGroup | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [passRate, setPassRate] = useState<number>(0);
  const [avgScore, setAvgScore] = useState<number>(0);
  const [avgProgress, setAvgProgress] = useState<number>(0);
  const [chartData, setChartData] = useState<Array<{ name: string; score: number }>>([]);
  const [weakTopics, setWeakTopics] = useState<Array<{ topic: string; count: number }>>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!id) return;
      setIsLoading(true);
      try {
        const [gData, sData] = await Promise.all([
          studentService.getGroups().then(groups => groups.find(g => g.id === id) || null),
          studentService.getStudents({ groupId: id })
        ]);
        setGroup(gData);
        setStudents(sData);

        const studentIds = new Set(sData.map(s => s.id));
        if (studentIds.size === 0) {
          setPassRate(0);
          setAvgScore(0);
          setAvgProgress(0);
          setChartData([]);
          setWeakTopics([]);
          return;
        }

        const [attemptsSnap, statsSnap, mistakesSnap, progressSnap, lessonsSnap, examsSnap, chaptersSnap] = await Promise.all([
          getDocs(collection(db, 'attempts')),
          getDocs(collection(db, 'studentStats')),
          getDocs(collection(db, 'studentMistakes')),
          getDocs(collection(db, 'studentProgress')),
          getDocs(query(collection(db, 'lessons'), where('status', '==', 'published'))),
          getDocs(collection(db, 'exams')),
          getDocs(collection(db, 'chapters')),
        ]);

        const submittedAttempts = attemptsSnap.docs
          .map(d => ({ id: d.id, ...(d.data() as any) }))
          .filter(a => studentIds.has(a.studentId) && a.status === 'submitted');

        if (submittedAttempts.length > 0) {
          const passed = submittedAttempts.filter(a => a.passed).length;
          const totalPct = submittedAttempts.reduce((acc, a) => acc + (Number(a.percentage) || 0), 0);
          setPassRate(Math.round((passed / submittedAttempts.length) * 100));
          setAvgScore(Math.round(totalPct / submittedAttempts.length));
        } else {
          // Fallback to studentStats accuracy if no formal exams completed yet
          let totalSuccess = 0;
          let passStats = 0;
          let statsCount = 0;
          statsSnap.docs.forEach(d => {
            if (studentIds.has(d.id)) {
              const rate = Number(d.data().successRate) || 0;
              totalSuccess += rate;
              if (rate >= 50) passStats++;
              statsCount++;
            }
          });
          setAvgScore(statsCount > 0 ? Math.round(totalSuccess / statsCount) : 0);
          setPassRate(statsCount > 0 ? Math.round((passStats / statsCount) * 100) : 0);
        }

        // Real completion progress per student against published lessons
        const publishedLessonsCount = lessonsSnap.size;
        if (publishedLessonsCount > 0) {
          const completedByStudent = new Map<string, number>();
          progressSnap.docs.forEach(d => {
            const data = d.data() as any;
            if (studentIds.has(data.studentId) && data.status === 'completed') {
              completedByStudent.set(data.studentId, (completedByStudent.get(data.studentId) || 0) + 1);
            }
          });
          let totalProgressPct = 0;
          studentIds.forEach(sid => {
            const done = completedByStudent.get(sid) || 0;
            totalProgressPct += Math.min(100, Math.round((done / publishedLessonsCount) * 100));
          });
          setAvgProgress(Math.round(totalProgressPct / studentIds.size));
        } else {
          setAvgProgress(0);
        }

        // Performance by exam / chapter from real attempts
        const examMap = new Map<string, any>();
        examsSnap.docs.forEach(d => examMap.set(d.id, d.data()));
        const chapterMap = new Map<string, string>();
        chaptersSnap.docs.forEach(d => chapterMap.set(d.id, d.data().title || d.id));

        const bucketScores = new Map<string, { sum: number; count: number }>();
        submittedAttempts.forEach(a => {
          const ex = examMap.get(a.examId);
          const label =
            (ex?.chapterId && chapterMap.get(ex.chapterId)) ||
            ex?.title ||
            'امتحان';
          const prev = bucketScores.get(label) || { sum: 0, count: 0 };
          prev.sum += Number(a.percentage) || 0;
          prev.count += 1;
          bucketScores.set(label, prev);
        });

        setChartData(
          Array.from(bucketScores.entries())
            .slice(0, 8)
            .map(([name, val]) => ({
              name,
              score: Math.round(val.sum / val.count),
            }))
        );

        // Weakest topics from real studentMistakes
        const topicMistakes = new Map<string, number>();
        mistakesSnap.docs.forEach(d => {
          const m = d.data() as any;
          if (studentIds.has(m.studentId) && !m.isResolved) {
            const t = m.topic || 'موضوع غير مصنف';
            topicMistakes.set(t, (topicMistakes.get(t) || 0) + (Number(m.wrongCount) || 1));
          }
        });
        setWeakTopics(
          Array.from(topicMistakes.entries())
            .map(([topic, count]) => ({ topic, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6)
        );
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [id]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  if (!group) return <div className="text-center py-20">المجموعة غير موجودة.</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link to="/admin/groups" className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors">
          <ArrowRight className="w-5 h-5 text-slate-600" />
        </Link>
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">{group.name}</h1>
          <p className="text-slate-600 mt-1">السنة: {group.academicYear} | الفرع: {group.branch === 'scientific' ? 'علمي' : 'أدبي'}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-primary-50 border-primary-100">
          <CardContent className="p-6">
            <Users className="w-6 h-6 text-primary-600 mb-2" />
            <p className="text-sm text-primary-800 font-medium mb-1">عدد الطلاب</p>
            <p className="text-3xl font-black text-primary-900">{students.length}</p>
          </CardContent>
        </Card>
        <Card className="bg-success-50 border-success-100">
          <CardContent className="p-6">
            <Target className="w-6 h-6 text-success-600 mb-2" />
            <p className="text-sm text-success-800 font-medium mb-1">نسبة النجاح العامة</p>
            <p className="text-3xl font-black text-success-900">{passRate}%</p>
          </CardContent>
        </Card>
        <Card className="bg-amber-50 border-amber-100">
          <CardContent className="p-6">
            <GraduationCap className="w-6 h-6 text-amber-600 mb-2" />
            <p className="text-sm text-amber-800 font-medium mb-1">متوسط الدرجات</p>
            <p className="text-3xl font-black text-amber-900">{avgScore}%</p>
          </CardContent>
        </Card>
        <Card className="bg-indigo-50 border-indigo-100">
          <CardContent className="p-6">
            <Activity className="w-6 h-6 text-indigo-600 mb-2" />
            <p className="text-sm text-indigo-800 font-medium mb-1">متوسط التقدم</p>
            <p className="text-3xl font-black text-indigo-900">{avgProgress}%</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>الأداء حسب الفصول والامتحانات</CardTitle></CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <div className="h-64 flex items-center justify-center text-sm text-slate-500">
                لا توجد محاولات امتحانية مكتملة لطلاب هذه المجموعة بعد.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: '#f8fafc' }} />
                    <Bar dataKey="score" name="متوسط الدرجة (%)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
           <CardHeader><CardTitle>أكثر المواضيع ضعفاً</CardTitle></CardHeader>
           <CardContent className="space-y-3">
             {weakTopics.length === 0 ? (
               <div className="py-16 text-center text-sm text-slate-500">
                 لا توجد أخطاء مسجلة غير محلولة لدى طلاب هذه المجموعة.
               </div>
             ) : (
               weakTopics.map((item) => (
                 <div key={item.topic} className="flex items-center justify-between p-3 bg-danger-50 rounded-xl border border-danger-100">
                    <span className="font-medium text-danger-800">{item.topic}</span>
                    <span className="text-sm font-bold text-danger-600">{item.count} خطأ</span>
                 </div>
               ))
             )}
           </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>طلاب المجموعة ({students.length})</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 font-bold text-slate-700">اسم الطالب</th>
                  <th className="p-4 font-bold text-slate-700">الكود</th>
                  <th className="p-4 font-bold text-slate-700">الحالة</th>
                  <th className="p-4 font-bold text-slate-700">تاريخ الانضمام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.length === 0 ? (
                  <tr><td colSpan={4} className="p-8 text-center text-slate-500">لا يوجد طلاب في هذه المجموعة.</td></tr>
                ) : students.map(s => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="p-4 font-bold text-slate-800">
                       <Link to={`/admin/students/${s.id}`} className="hover:text-primary-600 transition-colors">{s.fullName}</Link>
                    </td>
                    <td className="p-4 font-mono text-slate-600">{s.studentCode || '—'}</td>
                    <td className="p-4">
                      <span className={`px-2 py-1 text-xs font-bold rounded-full ${s.status === 'active' ? 'bg-success-100 text-success-700' : 'bg-slate-100 text-slate-600'}`}>
                        {s.status === 'active' ? 'نشط' : s.status}
                      </span>
                    </td>
                    <td className="p-4 text-sm text-slate-600">{formatSafeDate(s.createdAt)}</td>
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
