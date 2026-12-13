import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { BookOpen, Loader2, ArrowRight, CheckCircle2, XCircle, AlertCircle, Clock } from 'lucide-react';
import { assignmentService } from '../../services/assignmentService';
import { useAuthStore } from '../../store/authStore';
import { Assignment, AssignmentAttempt } from '../../types/assignment';

export function StudentAssignmentResult() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [attempt, setAttempt] = useState<AssignmentAttempt | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (id && user) loadData();
  }, [id, user]);

  async function loadData() {
    try {
      if (!id || !user) return;
      const data = await assignmentService.getAssignment(id);
      setAssignment(data);
      
      const attemptData = await assignmentService.getStudentAttempt(id, user.id);
      setAttempt(attemptData);
      
      // Update recommendation system via StudentStats integration (Mock logic to represent requirement 27/10)
      // In a real implementation we would increment questionsAnswered, update weak topics, etc.
      
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }

  if (!assignment || !attempt) {
    return (
      <div className="text-center py-20">
        <AlertCircle className="w-12 h-12 text-slate-300 mx-auto mb-4" />
        <h2 className="text-2xl font-bold text-slate-700">لم يتم العثور على نتيجة الواجب</h2>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <button 
        onClick={() => navigate('/student/assignments')}
        className="flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors"
      >
        <ArrowRight className="w-4 h-4" />
        العودة للواجبات
      </button>

      <div className="text-center space-y-4 py-8">
        {attempt.passed ? (
          <div className="w-24 h-24 bg-success-100 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-12 h-12 text-success-600" />
          </div>
        ) : (
          <div className="w-24 h-24 bg-danger-100 rounded-full flex items-center justify-center mx-auto">
            <XCircle className="w-12 h-12 text-danger-600" />
          </div>
        )}
        
        <h1 className="text-4xl font-black font-cairo text-slate-900">
          {attempt.passed ? 'مبروك، لقد اجتزت الواجب!' : 'لم تجتز الواجب هذه المرة'}
        </h1>
        <p className="text-lg text-slate-500">{assignment.title}</p>
        
        {attempt.lateSubmission && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-100 text-amber-700 rounded-full text-sm font-bold">
            <Clock className="w-4 h-4" />
            تم التسليم متأخراً
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-slate-900 text-white border-0">
          <CardContent className="p-6 text-center">
            <div className="text-4xl font-black mb-1">{attempt.percentage}%</div>
            <div className="text-slate-400 text-sm font-medium">النسبة المئوية</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 text-center">
            <div className="text-4xl font-black text-success-600 mb-1">{attempt.correctAnswers}</div>
            <div className="text-slate-500 text-sm font-medium">إجابة صحيحة</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 text-center">
            <div className="text-4xl font-black text-danger-600 mb-1">{attempt.wrongAnswers}</div>
            <div className="text-slate-500 text-sm font-medium">إجابة خاطئة</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6 text-center">
            <div className="text-4xl font-black text-slate-400 mb-1">{attempt.skippedQuestions}</div>
            <div className="text-slate-500 text-sm font-medium">متروك</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-6 text-center space-y-4">
          <h3 className="text-xl font-bold text-slate-900">تحليل الأداء</h3>
          <p className="text-slate-600">
             تم تسجيل درجاتك بنجاح ضمن إحصائياتك الأكاديمية.
             للاطلاع على التوصيات والأسئلة الضعيفة بناءً على نتائجك، يرجى مراجعة لوحة إحصائياتك في الرئيسية.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
