import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Users, BookOpen, Clock, Loader2, ArrowLeft, CheckSquare, FileText, Activity, Plus } from 'lucide-react';
import { studentService } from '../../services/studentService';
import { assignmentService } from '../../services/assignmentService';
import { submissionService } from '../../services/submissionService';
import { examService } from '../../services/examService';
import { useAuthStore } from '../../store/authStore';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Exam } from '../../types';
import { useTranslation } from '../../i18n';

export function TeacherDashboard() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [data, setData] = useState<{
    groupCount: number;
    studentCount: number;
    activeAssignments: number;
    pendingSubmissionsCount: number;
    pendingExamGradingsCount: number;
    exams: Exam[];
    groups: any[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        if (!user) return;

        const [groups, students, assignments, pendingSubmissions, exams, attempts] = await Promise.all([
          studentService.getGroups(),
          studentService.getStudents(),
          assignmentService.getAdminAssignments(),
          submissionService.getSubmissionsForTeacher({ status: 'WAITING_FOR_TEACHER' }),
          examService.getExams(),
          examService.getAllAttempts(),
        ]);

        const activeAssigs = assignments.filter(a => a.status === 'published');
        const pendingExamGradingsCount = attempts.filter(
          a => a.status === 'submitted' && (a.gradingStatus === 'PENDING_TEACHER' || a.gradingStatus === 'PARTIALLY_GRADED')
        ).length;

        setData({
          groupCount: groups.length,
          studentCount: students.length,
          activeAssignments: activeAssigs.length,
          pendingSubmissionsCount: pendingSubmissions.length,
          pendingExamGradingsCount,
          exams: exams.slice(0, 6),
          groups,
        });
      } catch (e: any) {
        console.warn('TeacherDashboard warning:', e?.message || e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [user]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  const displayName = (user as any)?.displayName || (user as any)?.name || (isEn ? 'Teacher' : 'أستاذ المادة');

  return (
    <div className="space-y-6 pb-8 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900">
            {isEn ? `Welcome, ${displayName}` : `مرحباً ${displayName}`}
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            {isEn
              ? 'Teacher dashboard to manage exams, monitor students, and grade handwritten & essay solutions.'
              : 'لوحة الأستاذ لإدارة الامتحانات، مراقبة الطلبة، وتصحيح الحلول الورقية والمقالية.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <Link to="/admin/exams/new" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <Plus className="w-4 h-4" /> {isEn ? 'Create Exam' : 'إنشاء امتحان'}
            </Button>
          </Link>
          <Link to="/admin/grading" className="w-full sm:w-auto">
            <Button className="w-full sm:w-auto min-h-[44px] h-11 bg-primary-600 hover:bg-primary-700 text-white font-bold gap-2">
              <CheckSquare className="w-4 h-4" /> {isEn ? 'Grading Center' : 'مركز تصحيح الحلول'}
            </Button>
          </Link>
        </div>
      </div>

      {/* Real Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard title={isEn ? 'Enrolled Students' : 'الطلاب المسجلون'} value={data?.studentCount || 0} icon={<Users className="w-6 h-6 text-primary-600" />} bg="bg-primary-50" />
        <MetricCard title={isEn ? 'Published Exams' : 'الامتحانات المعلنة'} value={data?.exams.filter(e => e.status === 'published').length || 0} icon={<FileText className="w-6 h-6 text-indigo-600" />} bg="bg-indigo-50" />
        <MetricCard title={isEn ? 'Exams Awaiting Grading' : 'امتحانات بانتظار التصحيح'} value={data?.pendingExamGradingsCount || 0} icon={<BookOpen className="w-6 h-6 text-amber-600" />} bg="bg-amber-50" />
        <MetricCard title={isEn ? 'Pending Solution Papers' : 'أوراق حل بانتظار التدقيق'} value={data?.pendingSubmissionsCount || 0} icon={<Clock className="w-6 h-6 text-red-600" />} bg="bg-red-50" />
      </div>

      {/* Exams Monitoring Quick Panel */}
      <Card className="border-slate-200">
        <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base sm:text-lg font-bold font-cairo">
            {isEn ? 'Exams & Live Monitoring' : 'الامتحانات والمراقبة المباشرة'}
          </CardTitle>
          <Link to="/admin/exams" className="text-xs font-bold text-primary-600 hover:underline flex items-center gap-1 whitespace-nowrap">
            {isEn ? 'View All Exams' : 'عرض كل الامتحانات'} <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
          </Link>
        </CardHeader>
        <CardContent>
          {data?.exams && data.exams.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.exams.map(ex => (
                <div key={ex.id} className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-800 text-sm truncate">{ex.title}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {isEn
                        ? `${ex.questionCount} questions • ${ex.totalMarks} marks • ${ex.status === 'published' ? 'Published' : 'Draft'}`
                        : `${ex.questionCount} أسئلة • ${ex.totalMarks} درجة • ${ex.status === 'published' ? 'منشور' : 'مسودة'}`}
                    </p>
                  </div>
                  <Link to={`/admin/exams/${ex.id}/monitor`} className="w-full sm:w-auto shrink-0">
                    <Button size="sm" variant="outline" className="w-full sm:w-auto min-h-[40px] gap-1.5 text-primary-700 border-primary-200">
                      <Activity className="w-4 h-4" /> {isEn ? 'Monitor & Grade' : 'متابعة وتصحيح'}
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-center py-6 text-slate-500 text-sm">
              {isEn ? 'No exams created yet.' : 'لا توجد امتحانات منشأة بعد.'}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Groups Section */}
      <Card className="border-slate-200">
        <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base sm:text-lg font-bold font-cairo">
            {isEn ? 'Study Groups' : 'المجموعات الدراسية'}
          </CardTitle>
          <Link to="/admin/groups" className="text-xs font-bold text-primary-600 hover:underline flex items-center gap-1 whitespace-nowrap">
            {isEn ? 'Manage Groups' : 'إدارة المجموعات'} <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
          </Link>
        </CardHeader>
        <CardContent>
          {data?.groups && data.groups.length > 0 ? (
            <div className="space-y-3">
              {data.groups.map(group => (
                <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-800 text-sm truncate">{group.name}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">{group.description || (isEn ? 'Study group' : 'مجموعة دراسية')}</p>
                  </div>
                  <span className="text-xs bg-white px-3 py-1 rounded-md border border-slate-200 font-bold text-slate-700 shrink-0 tabular-nums">
                    {group.studentCount || group.studentIds?.length || 0} {isEn ? 'students' : 'طالب'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-500 text-sm">
              {isEn ? 'No study groups created yet.' : 'لم يتم إنشاء مجموعات دراسية بعد.'}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MetricCard({ title, value, icon, bg }: { title: string; value: string | number; icon: React.ReactNode; bg: string }) {
  return (
    <Card className="border-slate-200">
      <CardContent className="p-4 flex flex-col justify-between h-full">
        <div className="flex justify-between items-start mb-4">
          <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center shrink-0`}>{icon}</div>
        </div>
        <div>
          <h3 className="text-2xl font-black text-slate-900 font-cairo">{value}</h3>
          <p className="text-xs font-medium text-slate-500 mt-1">{title}</p>
        </div>
      </CardContent>
    </Card>
  );
}
