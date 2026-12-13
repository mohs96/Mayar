import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { studentService } from '../../services/studentService';
import { examService } from '../../services/examService';
import { questionBankService } from '../../services/questionBankService';
import { Student, Attempt, StudentStats } from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Loader2, ArrowRight, User, Phone, Mail, School, CheckCircle, Target, AlertCircle, MapPin } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { formatSafeDate, formatSafeDateTime } from '../../lib/dateUtils';

export function AdminStudentProfile() {
  const { id } = useParams<{ id: string }>();
  const [student, setStudent] = useState<Student | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [stats, setStats] = useState<StudentStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!id) return;
      try {
        const [sData, aData, stData] = await Promise.all([
          studentService.getStudent(id),
          examService.getUserAttempts(id),
          questionBankService.getStudentStats(id)
        ]);
        setStudent(sData);
        setAttempts(aData.filter(a => a.status === 'submitted'));
        setStats(stData);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [id]);

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  if (!student) return <div className="text-center py-20">الطالب غير موجود.</div>;

  const avgExamScore = attempts.length > 0 
    ? Math.round(attempts.reduce((acc, a) => acc + a.percentage, 0) / attempts.length) 
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link to="/admin/students" className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors">
          <ArrowRight className="w-5 h-5 text-slate-600" />
        </Link>
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">{student.fullName}</h1>
          <p className="text-slate-600 font-mono mt-1">{student.studentCode}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-1">
          <CardHeader><CardTitle className="flex items-center gap-2"><User className="w-5 h-5" /> البيانات الأساسية</CardTitle></CardHeader>
          <CardContent className="space-y-3.5">
            <div className="flex items-center gap-3 text-slate-700">
               <Mail className="w-4 h-4 text-slate-400 shrink-0" />
               <span className="text-sm font-medium" dir="ltr">{student.email}</span>
            </div>
            <div className="flex items-center gap-3 text-slate-700">
               <Phone className="w-4 h-4 text-slate-400 shrink-0" />
               <span className="text-sm font-medium" dir="ltr">{student.phone || 'غير محدد'}</span>
            </div>
            {student.parentPhone && (
              <div className="flex items-center gap-3 text-slate-700">
                <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="text-xs font-medium">ولي الأمر: <span className="font-mono" dir="ltr">{student.parentPhone}</span></span>
              </div>
            )}
            <div className="flex items-center gap-3 text-slate-700">
               <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
               <span className="text-sm font-medium">{student.governorate || 'غير محددة'}</span>
            </div>
            <div className="flex items-center gap-3 text-slate-700">
               <School className="w-4 h-4 text-slate-400 shrink-0" />
               <span className="text-sm font-medium">{student.school || 'غير محدد'}</span>
            </div>
            {student.studyGoal && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <strong className="block text-slate-900 mb-0.5">الهدف الدراسي:</strong>
                {student.studyGoal}
              </div>
            )}
            <div className="border-t border-slate-100 pt-4 mt-4 grid grid-cols-2 gap-4">
               <div>
                 <p className="text-xs text-slate-500 mb-1">الصف والشعبة</p>
                 <p className="font-bold text-slate-800 text-sm">{student.section || student.className || 'السادس الإعدادي'}</p>
               </div>
               <div>
                 <p className="text-xs text-slate-500 mb-1">الفرع</p>
                 <p className="font-bold text-slate-800 text-sm">
                   {student.branch === 'applied'
                     ? 'تطبيقي'
                     : student.branch === 'biological'
                     ? 'أحيائي'
                     : student.branch === 'distinguished'
                     ? 'متميزين'
                     : student.branch === 'literary'
                     ? 'أدبي'
                     : 'علمي'}
                 </p>
               </div>
               <div>
                 <p className="text-xs text-slate-500 mb-1">السنة الدراسية</p>
                 <p className="font-bold text-slate-800 text-sm">{student.academicYear || 'غير محدد'}</p>
               </div>
               <div>
                 <p className="text-xs text-slate-500 mb-1">تاريخ الانضمام</p>
                 <p className="font-bold text-slate-800 text-sm">{formatSafeDate(student.createdAt, 'ar-IQ', 'N/A')}</p>
               </div>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader><CardTitle className="flex items-center gap-2"><Target className="w-5 h-5" /> الأداء العام</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
               <div className="p-4 bg-primary-50 rounded-2xl border border-primary-100">
                 <p className="text-xs text-primary-600 font-bold mb-1">الأسئلة المحلولة</p>
                 <p className="text-2xl font-black text-primary-900">{stats?.questionsAnswered || 0}</p>
               </div>
               <div className="p-4 bg-success-50 rounded-2xl border border-success-100">
                 <p className="text-xs text-success-600 font-bold mb-1">نسبة النجاح (الأسئلة)</p>
                 <p className="text-2xl font-black text-success-900">{stats?.successRate || 0}%</p>
               </div>
               <div className="p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
                 <p className="text-xs text-indigo-600 font-bold mb-1">عدد الامتحانات</p>
                 <p className="text-2xl font-black text-indigo-900">{attempts.length}</p>
               </div>
               <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100">
                 <p className="text-xs text-amber-600 font-bold mb-1">متوسط الامتحانات</p>
                 <p className="text-2xl font-black text-amber-900">{avgExamScore}%</p>
               </div>
            </div>
            
            {stats?.weakTopics && Object.keys(stats.weakTopics).length > 0 && (
              <div className="mt-8 border-t border-slate-100 pt-6">
                <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2"><AlertCircle className="w-4 h-4 text-danger-500" /> نقاط الضعف والمواضيع الصعبة</h3>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(stats.weakTopics).sort((a,b) => b[1] - a[1]).slice(0, 5).map(([topic, errors]) => (
                    <span key={topic} className="px-3 py-1.5 bg-danger-50 text-danger-700 text-sm font-medium rounded-lg border border-danger-100">
                      {topic} <span className="opacity-70 ml-1">({errors} أخطاء)</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>سجل الامتحانات ({attempts.length})</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 font-bold text-slate-700">رقم المحاولة</th>
                  <th className="p-4 font-bold text-slate-700">التاريخ</th>
                  <th className="p-4 font-bold text-slate-700">الوقت المستغرق</th>
                  <th className="p-4 font-bold text-slate-700">النتيجة</th>
                  <th className="p-4 font-bold text-slate-700">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-500">لا يوجد سجل امتحانات.</td></tr>
                ) : attempts.map(a => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="p-4 font-medium text-slate-800">محاولة {a.attemptNumber}</td>
                    <td className="p-4 text-sm text-slate-600">{formatSafeDateTime(a.submittedAt, 'ar-IQ', '—')}</td>
                    <td className="p-4 text-sm text-slate-600">{Math.floor((a.durationSeconds || 0)/60)} دقيقة</td>
                    <td className="p-4 font-bold font-mono">{a.percentage}%</td>
                    <td className="p-4">
                      {a.passed ? 
                        <span className="text-success-600 flex items-center gap-1 text-sm font-bold"><CheckCircle className="w-4 h-4" /> اجتياز</span> : 
                        <span className="text-danger-600 flex items-center gap-1 text-sm font-bold"><AlertCircle className="w-4 h-4" /> لم يجتز</span>
                      }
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
