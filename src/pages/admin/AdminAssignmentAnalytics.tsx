import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { ArrowRight, BookOpen, CheckCircle2, Clock, Loader2, Target, Users } from 'lucide-react';
import { assignmentService } from '../../services/assignmentService';
import { Assignment, AssignmentAttempt } from '../../types/assignment';
import { formatSafeDate } from '../../lib/dateUtils';

export function AdminAssignmentAnalytics() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [attempts, setAttempts] = useState<AssignmentAttempt[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [aList, attList] = await Promise.all([
          assignmentService.getAdminAssignments(),
          assignmentService.getAllAttempts(),
        ]);
        setAssignments(aList);
        setAttempts(attList);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const submitted = attempts.filter(a => a.status === 'completed' || a.status === 'late');
  const passed = submitted.filter(a => a.passed);
  const late = submitted.filter(a => a.status === 'late' || a.lateSubmission);
  const avgScore =
    submitted.length > 0
      ? Math.round(submitted.reduce((acc, a) => acc + (Number(a.percentage) || 0), 0) / submitted.length)
      : 0;
  const passRate = submitted.length > 0 ? Math.round((passed.length / submitted.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link to="/admin/assignments" className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors">
          <ArrowRight className="w-5 h-5 text-slate-600" />
        </Link>
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">تحليلات الواجبات</h1>
          <p className="text-slate-500 mt-1">متابعة معدلات التسليم والنجاح الفعلية لكل واجب</p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-primary-50 border-primary-100">
          <CardContent className="p-5">
            <BookOpen className="w-5 h-5 text-primary-600 mb-2" />
            <p className="text-xs text-primary-800 font-bold">إجمالي الواجبات</p>
            <p className="text-3xl font-black text-primary-900 mt-1">{assignments.length}</p>
          </CardContent>
        </Card>
        <Card className="bg-indigo-50 border-indigo-100">
          <CardContent className="p-5">
            <Users className="w-5 h-5 text-indigo-600 mb-2" />
            <p className="text-xs text-indigo-800 font-bold">التسليمات المكتملة</p>
            <p className="text-3xl font-black text-indigo-900 mt-1">{submitted.length}</p>
          </CardContent>
        </Card>
        <Card className="bg-success-50 border-success-100">
          <CardContent className="p-5">
            <CheckCircle2 className="w-5 h-5 text-success-600 mb-2" />
            <p className="text-xs text-success-800 font-bold">نسبة النجاح</p>
            <p className="text-3xl font-black text-success-900 mt-1">{passRate}%</p>
          </CardContent>
        </Card>
        <Card className="bg-amber-50 border-amber-100">
          <CardContent className="p-5">
            <Target className="w-5 h-5 text-amber-600 mb-2" />
            <p className="text-xs text-amber-800 font-bold">متوسط الدرجات (متأخر: {late.length})</p>
            <p className="text-3xl font-black text-amber-900 mt-1">{avgScore}%</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>تفاصيل الواجبات ({assignments.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="p-4 font-bold">الواجب</th>
                  <th className="p-4 font-bold">الحالة</th>
                  <th className="p-4 font-bold">التسليمات</th>
                  <th className="p-4 font-bold">نسبة النجاح</th>
                  <th className="p-4 font-bold">موعد التسليم</th>
                  <th className="p-4 font-bold">تعديل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-500">لا توجد واجبات مسجلة بعد.</td>
                  </tr>
                ) : (
                  assignments.map(a => {
                    const aAttempts = submitted.filter(at => at.assignmentId === a.id);
                    const aPassed = aAttempts.filter(at => at.passed).length;
                    const aRate = aAttempts.length > 0 ? Math.round((aPassed / aAttempts.length) * 100) : 0;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="p-4 font-bold text-slate-800">{a.title}</td>
                        <td className="p-4">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
                            {a.status === 'published' ? 'منشور' : a.status === 'closed' ? 'مغلق' : 'مسودة'}
                          </span>
                        </td>
                        <td className="p-4 font-mono">{aAttempts.length}</td>
                        <td className="p-4 font-mono font-bold text-primary-700">{aRate}%</td>
                        <td className="p-4 text-slate-600">{formatSafeDate(a.dueAt)}</td>
                        <td className="p-4">
                          <Link to={`/admin/assignments/edit/${a.id}`}>
                            <Button variant="outline" size="sm">فتح / تعديل</Button>
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
