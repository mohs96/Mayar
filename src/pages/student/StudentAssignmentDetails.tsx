import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { BookOpen, Loader2, Clock, AlertCircle, Play, FileText, ArrowRight } from 'lucide-react';
import { assignmentService } from '../../services/assignmentService';
import { useAuthStore } from '../../store/authStore';
import { Assignment, AssignmentAttempt } from '../../types/assignment';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { parseSafeDate } from '../../lib/dateUtils';

export function StudentAssignmentDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [attempt, setAttempt] = useState<AssignmentAttempt | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    if (id && user) loadData();
  }, [id, user]);

  async function loadData() {
    try {
      if (!id || !user) return;
      const data = await assignmentService.getAssignment(id);
      setAssignment(data);
      
      const uid = user.uid || user.id;
      const attemptData = await assignmentService.getStudentAttempt(id, uid);
      setAttempt(attemptData);
      
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const handleStart = () => {
    navigate(`/student/assignment/${id}/play`);
  };

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }

  if (!assignment) {
    return (
      <div className="text-center py-20">
        <AlertCircle className="w-12 h-12 text-slate-300 mx-auto mb-4" />
        <h2 className="text-2xl font-bold text-slate-700">الواجب غير موجود</h2>
      </div>
    );
  }

  const now = new Date();
  const dueDate = parseSafeDate(assignment.dueAt);
  const isPastDue = Boolean(dueDate && dueDate < now);
  const canStart = !isPastDue || assignment.allowLateSubmission;
  const hasInProgress = attempt?.status === 'in_progress';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <button 
        onClick={() => navigate('/student/assignments')}
        className="flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors"
      >
        <ArrowRight className="w-4 h-4" />
        العودة للواجبات
      </button>

      <div className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-slate-100 flex flex-col md:flex-row gap-6 items-start">
        <div className="w-16 h-16 bg-primary-50 rounded-2xl flex items-center justify-center shrink-0">
          <BookOpen className="w-8 h-8 text-primary-600" />
        </div>
        <div className="flex-1">
          <div className="flex justify-between items-start">
            <h1 className="text-3xl font-black font-cairo text-slate-900">{assignment.title}</h1>
            {isPastDue && (
              <span className="px-3 py-1 bg-danger-50 text-danger-600 text-sm font-bold rounded-full flex items-center gap-1">
                <AlertCircle className="w-4 h-4" />
                تجاوز موعد التسليم
              </span>
            )}
          </div>
          <p className="text-slate-600 mt-2 text-lg">{assignment.description}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          <Card>
            <CardContent className="p-6">
              <h3 className="text-xl font-bold font-cairo text-slate-900 mb-4 flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary-600" />
                التعليمات
              </h3>
              <div className="prose prose-slate max-w-none text-slate-600 leading-loose">
                {assignment.instructions || 'لا توجد تعليمات خاصة.'}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex justify-between items-center py-2 border-b border-slate-100">
                <span className="text-slate-500">عدد الأسئلة</span>
                <span className="font-bold text-slate-900">{assignment.totalQuestions}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-100">
                <span className="text-slate-500">إجمالي الدرجات</span>
                <span className="font-bold text-slate-900">{assignment.totalMarks}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-100">
                <span className="text-slate-500">درجة النجاح</span>
                <span className="font-bold text-success-600">{assignment.passingScore}</span>
              </div>
              {dueDate && (
                <div className="flex justify-between items-center py-2 border-b border-slate-100">
                  <span className="text-slate-500">موعد التسليم</span>
                  <span className="font-bold text-slate-900">{format(dueDate, 'PP', { locale: ar })}</span>
                </div>
              )}
              <div className="flex justify-between items-center py-2">
                <span className="text-slate-500">المحاولات المسموحة</span>
                <span className="font-bold text-slate-900">{assignment.maxAttempts}</span>
              </div>

              <div className="pt-4">
                {attempt?.status === 'completed' || attempt?.status === 'late' ? (
                  <Button 
                    variant="outline" 
                    className="w-full"
                    onClick={() => navigate(`/student/assignment-result/${assignment.id}`)}
                  >
                    عرض النتيجة
                  </Button>
                ) : (
                  <Button 
                    className="w-full gap-2"
                    size="lg"
                    onClick={handleStart}
                    disabled={!canStart || assignment.status === 'closed'}
                  >
                    {hasInProgress ? (
                      <>
                        <Clock className="w-5 h-5" />
                        متابعة الواجب
                      </>
                    ) : (
                      <>
                        <Play className="w-5 h-5" />
                        بدأ الواجب
                      </>
                    )}
                  </Button>
                )}
                {!canStart && attempt?.status !== 'completed' && attempt?.status !== 'late' && (
                  <p className="text-xs text-danger-600 text-center mt-2 font-medium">
                    عذراً، لا يمكن بدء الواجب بعد انتهاء موعد التسليم.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
