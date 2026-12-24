import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { 
  Users, KeyRound, PlayCircle, ShieldAlert, GraduationCap, 
  HelpCircle, CheckSquare, FileSpreadsheet, Activity, BookOpen,
  Plus, Users as UsersIcon, Database, ArrowRight, Clock, Loader2,
  AlertCircle, RotateCcw
} from 'lucide-react';
import { AdminDashboardMetrics, dashboardService } from '../../services/dashboardService';
import { getAccessToken } from './AdminGoogleSheets';
import { useAuthStore } from '../../store/authStore';
import { TeacherDashboard } from './TeacherDashboard';
import { formatSafeDateTime } from '../../lib/dateUtils';
import { useTranslation } from '../../i18n';

export function AdminDashboard() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const dateLocale = isEn ? 'en-US' : 'ar-IQ';
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [sheetsStatus, setSheetsStatus] = useState<boolean>(false);
  const [sheetsChecking, setSheetsChecking] = useState(true);

  const loadDashboard = useCallback(async (isCancelled?: () => boolean) => {
    if (!user?.uid || user.role === 'teacher') {
      setIsLoading(false);
      setSheetsChecking(false);
      return;
    }

    setIsLoading(true);
    setMetricsError(null);
    try {
      const [m, acts, token] = await Promise.all([
        dashboardService.getAdminDashboardMetrics(),
        dashboardService.getRecentActivity(10),
        getAccessToken().catch(() => null),
      ]);
      if (isCancelled?.()) return;
      setMetrics(m);
      setActivities(acts);
      setSheetsStatus(!!token);
      if (m.hasError && m.errorMessage) {
        setMetricsError(m.errorMessage);
      }
    } catch {
      if (isCancelled?.()) return;
      setMetricsError(
        isEn
          ? 'Could not connect to the database to load stats. Please try again.'
          : 'تعذر الاتصال بقاعدة البيانات لتحميل الإحصائيات. يرجى إعادة المحاولة.'
      );
    } finally {
      if (!isCancelled?.()) {
        setIsLoading(false);
        setSheetsChecking(false);
      }
    }
  }, [user?.uid, user?.role]);

  useEffect(() => {
    let cancelled = false;
    void loadDashboard(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  if (user?.role === 'teacher') {
    return <TeacherDashboard />;
  }

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold font-cairo text-slate-900 leading-snug">
            {isEn ? 'Welcome to Miyar Admin Dashboard' : 'مرحبًا بك في لوحة تحكم مِعيار'}
          </h1>
          <p className="text-slate-600 mt-1 text-xs sm:text-sm">
            {isEn ? 'Overview of platform performance and student activity.' : 'نظرة عامة على أداء المنصة والطلاب.'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <Link to="/admin/students/import" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <FileSpreadsheet className="w-4 h-4" /> {isEn ? 'Import Students' : 'استيراد طلاب'}
            </Button>
          </Link>
          <Link to="/admin/questions/new" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <HelpCircle className="w-4 h-4" /> {isEn ? 'Add Question' : 'إضافة سؤال'}
            </Button>
          </Link>
          <Link to="/admin/exams/new" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto min-h-[44px] h-11 gap-2">
              <CheckSquare className="w-4 h-4" /> {isEn ? 'Create Exam' : 'إنشاء امتحان'}
            </Button>
          </Link>
        </div>
      </div>

      {metricsError && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{metricsError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard()}
            className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 gap-1.5 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isEn ? 'Retry' : 'إعادة المحاولة'}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
        <MetricCard title={isEn ? 'Total Students' : 'إجمالي الطلاب'} value={metrics?.totalStudents || 0} icon={<Users className="w-6 h-6 text-primary-600" />} bg="bg-primary-50" />
        <MetricCard title={isEn ? 'Active Students' : 'الطلاب النشطون'} value={metrics?.activeStudents || 0} icon={<Activity className="w-6 h-6 text-success-600" />} bg="bg-success-50" />
        <MetricCard title={isEn ? 'Suspended Students' : 'الطلاب الموقوفون'} value={metrics?.suspendedStudents || 0} icon={<ShieldAlert className="w-6 h-6 text-danger-600" />} bg="bg-danger-50" />
        <MetricCard title={isEn ? 'Total Groups' : 'إجمالي المجموعات'} value={metrics?.totalGroups || 0} icon={<UsersIcon className="w-6 h-6 text-indigo-600" />} bg="bg-indigo-50" />
        <MetricCard title={isEn ? 'Published Lessons' : 'الدروس المنشورة'} value={metrics?.totalLessons || 0} icon={<PlayCircle className="w-6 h-6 text-purple-600" />} bg="bg-purple-50" />
        <MetricCard title={isEn ? 'Total Questions' : 'إجمالي الأسئلة'} value={metrics?.totalQuestions || 0} icon={<HelpCircle className="w-6 h-6 text-blue-600" />} bg="bg-blue-50" />
        <MetricCard title={isEn ? 'Ministerial Questions' : 'الأسئلة الوزارية'} value={metrics?.ministerialQuestions || 0} icon={<BookOpen className="w-6 h-6 text-amber-600" />} bg="bg-amber-50" />
        <MetricCard title={isEn ? 'Total Exams' : 'إجمالي الامتحانات'} value={metrics?.totalExams || 0} icon={<CheckSquare className="w-6 h-6 text-emerald-600" />} bg="bg-emerald-50" />
        <MetricCard title={isEn ? 'Total Attempts' : 'إجمالي المحاولات'} value={metrics?.totalAttempts || 0} icon={<GraduationCap className="w-6 h-6 text-orange-600" />} bg="bg-orange-50" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        
        <div className="lg:col-span-2 space-y-6 min-w-0">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle>{isEn ? 'Recent Activity' : 'أحدث النشاطات'}</CardTitle>
              <Link to="/admin/activity" className="text-sm text-primary-600 hover:underline whitespace-nowrap shrink-0">
                {isEn ? 'View All' : 'عرض الكل'}
              </Link>
            </CardHeader>
            <CardContent>
              {activities.length === 0 ? (
                <p className="text-slate-500 text-sm p-4 text-center">
                  {isEn ? 'No activity recorded yet.' : 'لا توجد نشاطات مسجلة.'}
                </p>
              ) : (
                <div className="space-y-3 sm:space-y-4">
                  {activities.map((act) => (
                    <div key={act.id} className="flex items-start gap-3 py-3 border-b border-slate-100 last:border-0 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                        <Activity className="w-4 h-4 text-slate-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <p className="text-sm font-bold text-slate-900 truncate">{formatAction(act.action, isEn)}</p>
                          <div className="text-[11px] text-slate-400 whitespace-nowrap flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" /> {formatSafeDateTime(act.createdAt, dateLocale, 'N/A')}
                          </div>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 break-words line-clamp-2">
                          {act.metadata ? JSON.stringify(act.metadata) : `${act.targetType}: ${act.targetId}`}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Google Drive & Sheets</CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`p-4 rounded-xl border ${sheetsStatus ? 'bg-success-50 border-success-100' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-center gap-3 mb-4">
                   <div className="p-2 bg-white rounded-lg shadow-sm">
                     <FileSpreadsheet className={`w-6 h-6 ${sheetsStatus ? 'text-success-600' : 'text-slate-400'}`} />
                   </div>
                   <div>
                     <h3 className="font-bold text-slate-900">{isEn ? 'Connection Status' : 'حالة الربط'}</h3>
                     <p className={`text-sm font-medium ${sheetsStatus ? 'text-success-700' : 'text-slate-500'}`}>
                       {sheetsChecking
                         ? isEn ? 'Checking...' : 'جاري التحقق...'
                         : sheetsStatus
                           ? isEn ? 'Connected' : 'متصل'
                           : isEn ? 'Disconnected' : 'غير متصل'}
                     </p>
                   </div>
                </div>
                <Link to="/admin/integrations/google-sheets">
                  <Button className="w-full gap-2" variant={sheetsStatus ? "outline" : "primary"}>
                    {sheetsStatus ? (isEn ? 'Manage Integration' : 'إدارة الربط') : (isEn ? 'Connect Now' : 'تفعيل الربط')}{' '}
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{isEn ? 'Quick Actions' : 'إجراءات سريعة'}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
               <Link to="/admin/groups"><Button variant="outline" className="w-full justify-start gap-2 h-11"><Plus className="w-4 h-4" /> {isEn ? 'Create Group' : 'إنشاء مجموعة'}</Button></Link>
               <Link to="/admin/students/codes"><Button variant="outline" className="w-full justify-start gap-2 h-11"><KeyRound className="w-4 h-4" /> {isEn ? 'Generate Student Codes' : 'توليد أكواد طلاب'}</Button></Link>
               <Link to="/admin/reports"><Button variant="outline" className="w-full justify-start gap-2 h-11"><Database className="w-4 h-4" /> {isEn ? 'View Reports' : 'عرض التقارير'}</Button></Link>
            </CardContent>
          </Card>
        </div>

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

function formatAction(action: string, isEn: boolean) {
  const map: Record<string, string> = isEn
    ? {
        create_student: 'Student added',
        update_student: 'Student updated',
        update_status_active: 'Student activated',
        update_status_suspended: 'Student suspended',
        generate_codes_bulk: 'Activation codes generated',
        create_group: 'Group created',
        create_question: 'Question created',
        publish_question: 'Question published',
        create_exam: 'Exam created',
      }
    : {
        create_student: 'تم إضافة طالب',
        update_student: 'تحديث بيانات طالب',
        update_status_active: 'تم تفعيل طالب',
        update_status_suspended: 'تم إيقاف طالب',
        generate_codes_bulk: 'تم توليد أكواد تفعيل',
        create_group: 'تم إنشاء مجموعة',
        create_question: 'تم إنشاء سؤال',
        publish_question: 'تم نشر سؤال',
        create_exam: 'تم إنشاء امتحان',
      };
  return map[action] || action;
}
