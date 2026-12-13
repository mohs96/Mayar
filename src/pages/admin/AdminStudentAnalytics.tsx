import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card';
import { Loader2, Users, Activity, LogIn, PenTool, Coffee } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { parseSafeDate } from '../../lib/dateUtils';

export function AdminStudentAnalytics() {
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [studentsSnap, attemptsSnap, progressSnap, statsSnap] = await Promise.all([
          getDocs(collection(db, 'students')),
          getDocs(collection(db, 'attempts')),
          getDocs(collection(db, 'studentProgress')),
          getDocs(collection(db, 'studentStats')),
        ]);

        const now = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        const sevenDaysAgo = now - 7 * dayMs;
        const oneDayAgo = now - dayMs;

        const students = studentsSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
        const attempts = attemptsSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));

        const activeStudents = students.filter(s => s.status === 'active').length;
        const newLast7Days = students.filter(s => {
          const dt = parseSafeDate(s.createdAt);
          return dt ? dt.getTime() >= sevenDaysAgo : false;
        }).length;

        const recentStudents24h = new Set<string>();
        students.forEach(s => {
          const dt = parseSafeDate(s.lastLoginAt) || parseSafeDate(s.updatedAt);
          if (dt && dt.getTime() >= oneDayAgo) recentStudents24h.add(s.id);
        });
        attempts.forEach(a => {
          const dt = parseSafeDate(a.submittedAt) || parseSafeDate(a.startedAt);
          if (dt && dt.getTime() >= oneDayAgo && a.studentId) recentStudents24h.add(a.studentId);
        });

        const examStudentIds = new Set<string>();
        attempts.forEach(a => {
          if (a.studentId) examStudentIds.add(a.studentId);
        });

        const studiedStudentIds = new Set<string>(examStudentIds);
        progressSnap.docs.forEach(d => {
          const sid = d.data().studentId;
          if (sid) studiedStudentIds.add(sid);
        });
        statsSnap.docs.forEach(d => {
          if ((Number(d.data().questionsAnswered) || 0) > 0) studiedStudentIds.add(d.id);
        });

        const notStartedCount = students.filter(s => s.status === 'active' && !studiedStudentIds.has(s.id)).length;

        // Build last 7 days buckets
        const buckets: Array<{
          key: string;
          label: string;
          newCount: number;
          activeEnd: number;
          examParticipants: Set<string>;
        }> = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now - i * dayMs);
          const key = d.toISOString().slice(0, 10);
          const label = `${d.getDate()}/${d.getMonth() + 1}`;
          buckets.push({ key, label, newCount: 0, activeEnd: 0, examParticipants: new Set() });
        }

        const bucketByKey = new Map(buckets.map(b => [b.key, b]));

        students.forEach(s => {
          const dt = parseSafeDate(s.createdAt);
          if (dt) {
            const key = dt.toISOString().slice(0, 10);
            const b = bucketByKey.get(key);
            if (b) b.newCount += 1;
          }
          if (s.status === 'active') {
            const createdMs = dt ? dt.getTime() : 0;
            buckets.forEach(b => {
              const endOfDayMs = new Date(`${b.key}T23:59:59.999Z`).getTime();
              if (!dt || createdMs <= endOfDayMs) {
                b.activeEnd += 1;
              }
            });
          }
        });

        attempts.forEach(a => {
          const dt = parseSafeDate(a.startedAt) || parseSafeDate(a.submittedAt);
          if (dt && a.studentId) {
            const key = dt.toISOString().slice(0, 10);
            const b = bucketByKey.get(key);
            if (b) b.examParticipants.add(a.studentId);
          }
        });

        setData({
          newLast7Days,
          activeStudents,
          recent24h: recentStudents24h.size,
          examTakers: examStudentIds.size,
          notStarted: notStartedCount,
          growth: buckets.map(b => ({ date: b.label, new: b.newCount, active: b.activeEnd })),
          examParticipation: buckets.map(b => ({ date: b.label, participants: b.examParticipants.size })),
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
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">تحليلات الطلاب</h1>
        <p className="text-slate-600 mt-1">تتبع نمو الطلاب ونشاطهم الفعلي على المنصة.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <MetricCard title="الطلاب الجدد (7 أيام)" value={data?.newLast7Days ?? 0} icon={<Users className="w-6 h-6 text-primary-600" />} bg="bg-primary-50" />
        <MetricCard title="الطلاب النشطون" value={data?.activeStudents ?? 0} icon={<Activity className="w-6 h-6 text-success-600" />} bg="bg-success-50" />
        <MetricCard title="نشاط حديث (24 ساعة)" value={data?.recent24h ?? 0} icon={<LogIn className="w-6 h-6 text-indigo-600" />} bg="bg-indigo-50" />
        <MetricCard title="أدوا امتحاناً" value={data?.examTakers ?? 0} icon={<PenTool className="w-6 h-6 text-amber-600" />} bg="bg-amber-50" />
        <MetricCard title="لم يبدأوا الدراسة" value={data?.notStarted ?? 0} icon={<Coffee className="w-6 h-6 text-slate-600" />} bg="bg-slate-50" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>نمو الطلاب (Student Growth)</CardTitle>
            <CardDescription>الطلاب الجدد والنشطون خلال آخر 7 أيام</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data?.growth || []} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} />
                  <Line type="monotone" dataKey="new" name="طلاب جدد" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                  <Line type="monotone" dataKey="active" name="طلاب نشطون" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>المشاركة في الامتحانات</CardTitle>
            <CardDescription>عدد الطلاب الذين أجروا امتحانات يومياً (آخر 7 أيام)</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data?.examParticipation || []} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} />
                  <Line type="monotone" dataKey="participants" name="مشارك" stroke="#f59e0b" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>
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
