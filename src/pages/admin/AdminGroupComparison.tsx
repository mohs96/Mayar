import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { collection, query, where, getDocs, getCountFromServer } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { studentService } from '../../services/studentService';

export function AdminGroupComparison() {
  const [data, setData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const groups = await studentService.getGroups();
        const activeGroups = groups.filter(g => g.status === 'active').slice(0, 5); // Limit to top 5 for perf
        
        const statsSnap = await getDocs(collection(db, 'studentStats'));
        const statsById = new Map<string, any>();
        statsSnap.docs.forEach(d => statsById.set(d.id, d.data()));

        const comparisons = await Promise.all(activeGroups.map(async (g) => {
          const studentsQ = query(collection(db, 'students'), where('groupId', '==', g.id));
          const studentsSnap = await getDocs(studentsQ);
          const studentIds = studentsSnap.docs.map(d => d.id);
          
          let totalScore = 0;
          let passCount = 0;
          let statsCount = 0;

          for (const sid of studentIds) {
            const stat = statsById.get(sid);
            if (stat) {
              const rate = Number(stat.successRate) || 0;
              totalScore += rate;
              if (rate >= 50) passCount++;
              statsCount++;
            }
          }
          
          return {
            name: g.name,
            studentCount: studentIds.length,
            avgScore: statsCount > 0 ? Math.round(totalScore / statsCount) : 0,
            passRate: statsCount > 0 ? Math.round((passCount / statsCount) * 100) : 0,
          };
        }));
        
        setData(comparisons);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-10"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  if (data.length === 0) return <p className="text-center text-slate-500 py-10">لا توجد مجموعات للمقارنة.</p>;

  return (
    <Card>
      <CardHeader>
        <CardTitle>مقارنة أداء المجموعات (بيانات حقيقية)</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="left" orientation="left" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: '#f8fafc' }} />
              <Legend />
              <Bar yAxisId="left" dataKey="studentCount" name="عدد الطلاب" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={40} />
              <Bar yAxisId="right" dataKey="avgScore" name="متوسط النجاح (%)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} />
              <Bar yAxisId="right" dataKey="passRate" name="نسبة اجتياز 50%" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
