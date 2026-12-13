import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { examService } from '../../services/examService';
import { Exam } from '../../types';
import { Loader2, Plus, Edit, Trash2, CheckCircle, Clock, Activity } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';

export function AdminExams() {
  const [exams, setExams] = useState<Exam[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setIsLoading(true);
    try {
      const data = await examService.getExams();
      setExams(data);
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      await examService.deleteExam(id);
      setConfirmDeleteId(null);
      loadData();
    } catch (error) {
      console.error(error);
      setErrorMsg('تعذر حذف الامتحان. يرجى المحاولة مرة أخرى.');
    }
  };

  const getTypeLabel = (type: string) => {
    const types: any = {
      practice: 'تدريب',
      lesson_test: 'اختبار درس',
      unit_test: 'اختبار وحدة',
      chapter_test: 'اختبار فصل',
      comprehensive: 'شامل',
      ministerial_simulation: 'محاكاة وزاري',
      diagnostic: 'تشخيصي'
    };
    return types[type] || type;
  };

  const getDeliveryLabel = (mode?: string) => {
    if (mode === 'paper') return 'ورقي للطباعة';
    if (mode === 'hybrid') return 'هجين (إلكتروني + ورقي)';
    return 'إلكتروني';
  };

  if (isLoading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">إدارة الامتحانات</h1>
          <p className="text-slate-600 mt-1">إنشاء وتعديل ومتابعة وتصحيح الامتحانات والاختبارات</p>
        </div>
        <div className="flex gap-2">
          <Link to="/admin/exams/analytics">
             <Button variant="outline" className="gap-2">
               <CheckCircle className="w-5 h-5" /> الإحصائيات
             </Button>
          </Link>
          <Link to="/admin/exams/new">
            <Button className="gap-2">
              <Plus className="w-5 h-5" /> امتحان جديد
            </Button>
          </Link>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">إغلاق</button>
        </div>
      )}

      <Card className="border-slate-200">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 font-bold text-slate-700">الامتحان</th>
                  <th className="p-4 font-bold text-slate-700">النوع والنمط</th>
                  <th className="p-4 font-bold text-slate-700">المدة والأسئلة</th>
                  <th className="p-4 font-bold text-slate-700">الحالة</th>
                  <th className="p-4 font-bold text-slate-700">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exams.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      لا توجد امتحانات. أنشئ امتحانك الأول.
                    </td>
                  </tr>
                ) : exams.map(e => (
                  <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-4">
                      <div className="font-bold text-slate-800">{e.title}</div>
                      <div className="text-sm text-slate-500 line-clamp-1 max-w-xs">{e.description}</div>
                    </td>
                    <td className="p-4 text-slate-600">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="px-2.5 py-1 bg-primary-50 text-primary-700 rounded-full text-xs font-bold">
                          {getTypeLabel(e.type)}
                        </span>
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-medium">
                          {getDeliveryLabel(e.deliveryMode)}
                        </span>
                      </div>
                    </td>
                    <td className="p-4">
                       <div className="text-slate-600 flex items-center gap-1 text-sm"><Clock className="w-4 h-4"/> {e.durationMinutes} دقيقة</div>
                       <div className="text-slate-500 text-xs mt-1">{e.questionCount} أسئلة - {e.totalMarks} درجة ({e.modelsCount || 1} نموذج)</div>
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 text-xs rounded-full ${
                        e.status === 'published' ? 'bg-success-100 text-success-700' : 
                        e.status === 'closed' ? 'bg-danger-100 text-danger-700' : 'bg-warning-100 text-warning-700'
                      }`}>
                        {e.status === 'published' ? 'متاح' : e.status === 'closed' ? 'مغلق' : 'مسودة'}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <Link to={`/admin/exams/${e.id}/monitor`}>
                          <Button variant="outline" size="sm" className="h-8 px-2.5 gap-1 text-primary-700 border-primary-200 hover:bg-primary-50">
                            <Activity className="w-4 h-4" /> متابعة وتصحيح
                          </Button>
                        </Link>
                        <Link to={`/admin/exams/edit/${e.id}`}>
                          <Button variant="outline" size="sm" className="h-8 px-2">
                            <Edit className="w-4 h-4" />
                          </Button>
                        </Link>
                        {confirmDeleteId === e.id ? (
                          <div className="flex items-center gap-1">
                            <Button variant="outline" size="sm" onClick={() => handleDelete(e.id)} className="h-8 px-2 text-xs bg-rose-600 text-white border-rose-600 hover:bg-rose-700">
                              تأكيد الحذف
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => setConfirmDeleteId(null)} className="h-8 px-2 text-xs">
                              إلغاء
                            </Button>
                          </div>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => setConfirmDeleteId(e.id)} className="h-8 px-2 text-danger-600 hover:bg-danger-50 hover:border-danger-200">
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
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
