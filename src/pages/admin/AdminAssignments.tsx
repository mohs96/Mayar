import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Plus, Search, Loader2, BookOpen, Clock, AlertCircle, Edit, Settings } from 'lucide-react';
import { assignmentService } from '../../services/assignmentService';
import { Assignment } from '../../types/assignment';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { parseSafeDate } from '../../lib/dateUtils';

export function AdminAssignments() {
  const navigate = useNavigate();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    loadAssignments();
  }, []);

  async function loadAssignments() {
    try {
      const data = await assignmentService.getAdminAssignments();
      setAssignments(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const filtered = assignments.filter(a => 
    a.title.includes(search) || a.description?.includes(search)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">إدارة الواجبات</h1>
          <p className="text-slate-500 mt-1">إنشاء ومتابعة الواجبات المدرسية للطلاب والمجموعات</p>
        </div>
        <Button onClick={() => navigate('/admin/assignments/new')} className="gap-2">
          <Plus className="w-5 h-5" />
          إنشاء واجب جديد
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>البحث والتصفية</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="relative max-w-md">
            <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input 
              type="text"
              placeholder="بحث باسم الواجب..." 
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none"
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>
      ) : filtered.length === 0 ? (
        <Card className="py-20 text-center">
          <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-700">لا توجد واجبات مسجلة</h3>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map(assignment => (
            <Card key={assignment.id} className="flex flex-col">
              <CardContent className="p-6 flex flex-col h-full relative">
                <div className={`absolute top-4 left-4 px-3 py-1 rounded-full text-xs font-bold ${
                  assignment.status === 'published' ? 'bg-success-50 text-success-700' :
                  assignment.status === 'closed' ? 'bg-slate-100 text-slate-700' :
                  'bg-amber-50 text-amber-700'
                }`}>
                  {assignment.status === 'published' ? 'منشور' : assignment.status === 'closed' ? 'مغلق' : 'مسودة'}
                </div>
                
                <h3 className="text-xl font-bold font-cairo text-slate-900 mt-6">{assignment.title}</h3>
                <p className="text-slate-500 text-sm mt-2 line-clamp-2">{assignment.description}</p>
                
                <div className="space-y-2 mt-6 flex-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">الأسئلة:</span>
                    <span className="font-bold text-slate-800">{assignment.totalQuestions}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">الدرجة:</span>
                    <span className="font-bold text-slate-800">{assignment.totalMarks}</span>
                  </div>
                  {parseSafeDate(assignment.dueAt) && (
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">التسليم:</span>
                      <span className="font-bold text-danger-600">
                        {format(parseSafeDate(assignment.dueAt)!, 'PP', { locale: ar })}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-4 mt-4 border-t border-slate-100 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 gap-2" onClick={() => navigate(`/admin/assignments/edit/${assignment.id}`)}>
                    <Edit className="w-4 h-4" /> تعديل
                  </Button>
                  <Button variant="outline" size="sm" className="flex-1 gap-2" onClick={() => navigate(`/admin/assignments/analytics`)}>
                    <Settings className="w-4 h-4" /> تحليل
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
