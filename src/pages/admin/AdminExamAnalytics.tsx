import React, { useEffect, useState } from 'react';
import { examService } from '../../services/examService';
import { Attempt, Exam } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, Users, CheckCircle, XCircle, Clock } from 'lucide-react';
import { formatSafeDate } from '../../lib/dateUtils';

export function AdminExamAnalytics() {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [aData, eData] = await Promise.all([
          examService.getAllAttempts(),
          examService.getExams()
        ]);
        setAttempts(aData);
        setExams(eData);
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const completed = attempts.filter(a => a.status === 'submitted');
  const passed = completed.filter(a => a.passed);
  const passRate = completed.length > 0 ? Math.round((passed.length / completed.length) * 100) : 0;
  const avgScore = completed.length > 0 ? Math.round(completed.reduce((acc, a) => acc + a.percentage, 0) / completed.length) : 0;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold font-cairo text-slate-900">إحصائيات الامتحانات</h1>
      
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-primary-50 border-primary-100">
          <CardContent className="p-6">
            <p className="text-sm text-primary-800 font-medium mb-1">إجمالي المحاولات المكتملة</p>
            <p className="text-3xl font-bold text-primary-900">{completed.length}</p>
          </CardContent>
        </Card>
        <Card className="bg-success-50 border-success-100">
          <CardContent className="p-6">
            <p className="text-sm text-success-800 font-medium mb-1">نسبة النجاح العامة</p>
            <p className="text-3xl font-bold text-success-900">{passRate}%</p>
          </CardContent>
        </Card>
        <Card className="bg-warning-50 border-warning-100">
          <CardContent className="p-6">
            <p className="text-sm text-warning-800 font-medium mb-1">متوسط الدرجات</p>
            <p className="text-3xl font-bold text-warning-900">{avgScore}%</p>
          </CardContent>
        </Card>
        <Card className="bg-slate-50 border-slate-200">
          <CardContent className="p-6">
            <p className="text-sm text-slate-800 font-medium mb-1">الامتحانات المنشورة</p>
            <p className="text-3xl font-bold text-slate-900">{exams.filter(e => e.status === 'published').length}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>أحدث المحاولات المكتملة</CardTitle></CardHeader>
        <CardContent>
          {completed.slice(0, 10).map(a => {
            const exam = exams.find(e => e.id === a.examId);
            return (
              <div key={a.id} className="flex items-center justify-between p-4 border-b border-slate-100 last:border-0">
                <div>
                  <p className="font-bold text-slate-800">{exam?.title || 'امتحان محذوف'}</p>
                  <p className="text-xs text-slate-500">طالب: {a.studentId}</p>
                </div>
                <div className="flex items-center gap-4 text-sm font-medium">
                  <span className={a.passed ? 'text-success-600' : 'text-danger-600'}>{a.percentage}%</span>
                  <span className="text-slate-500">{formatSafeDate(a.submittedAt, 'ar-IQ', '—')}</span>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>
    </div>
  );
}
