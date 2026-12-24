import React, { useEffect, useState } from 'react';
import { Card, CardContent } from '../../components/ui/Card';
import { BookOpen, Loader2, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import { assignmentService } from '../../services/assignmentService';
import { useAuthStore } from '../../store/authStore';
import { Assignment, AssignmentAttempt } from '../../types/assignment';
import { format } from 'date-fns';
import { ar, enUS } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { parseSafeDate } from '../../lib/dateUtils';
import { useTranslation } from '../../i18n';

export function StudentAssignments() {
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const navigate = useNavigate();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [attempts, setAttempts] = useState<Record<string, AssignmentAttempt>>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  async function loadData() {
    try {
      if (!user) return;
      const uid = user.uid || user.id;
      // 1. Load assignments for this student
      const userAssignments = await assignmentService.getStudentAssignments(uid, (user as any).groupId);
      setAssignments(userAssignments);

      // 2. Load attempts
      const attemptsQ = query(collection(db, 'assignmentAttempts'), where('studentId', '==', uid));
      const attemptsSnap = await getDocs(attemptsQ);
      const attemptMap: Record<string, AssignmentAttempt> = {};
      attemptsSnap.docs.forEach(d => {
        const data = d.data() as AssignmentAttempt;
        // Keep the latest if multiple
        attemptMap[data.assignmentId] = { id: d.id, ...data };
      });
      setAttempts(attemptMap);
      
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-600" /></div>;
  }

  const getStatusInfo = (a: Assignment) => {
    const attempt = attempts[a.id];
    
    // Check deadline
    const now = new Date();
    const dueDate = parseSafeDate(a.dueAt);
    const isPastDue = Boolean(dueDate && dueDate < now);

    if (attempt?.status === 'completed' || attempt?.status === 'late') {
       return { label: isEn ? 'Completed' : 'مكتمل', color: 'text-success-600 bg-success-50', icon: CheckCircle2 };
    }
    if (a.status === 'closed') {
       return { label: isEn ? 'Closed' : 'مغلق', color: 'text-slate-600 bg-slate-100', icon: CheckCircle2 };
    }
    if (attempt?.status === 'in_progress') {
       return { label: isEn ? 'In Progress' : 'قيد التنفيذ', color: 'text-amber-600 bg-amber-50', icon: Clock };
    }
    if (isPastDue) {
       return { label: isEn ? 'Overdue' : 'متأخر', color: 'text-danger-600 bg-danger-50', icon: AlertCircle };
    }
    
    return { label: isEn ? 'New' : 'جديد', color: 'text-primary-600 bg-primary-50', icon: BookOpen };
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold font-cairo text-slate-900">
          {isEn ? 'Assignments & Tasks' : 'الواجبات والمهام'}
        </h1>
        <p className="text-slate-500 mt-1">
          {isEn ? 'Track your coursework and study assignments' : 'تتبع مهامك وواجباتك الدراسية'}
        </p>
      </div>

      {assignments.length === 0 ? (
        <Card className="py-20 border-slate-100 bg-white">
          <CardContent className="flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
              <BookOpen className="w-8 h-8 text-slate-300" />
            </div>
            <h3 className="text-lg font-bold text-slate-800 mb-1">
              {isEn ? 'No assignments yet' : 'لا توجد واجبات حالياً'}
            </h3>
            <p className="text-slate-500 text-sm">
              {isEn ? 'No assignments or tasks have been assigned to you yet.' : 'لم يتم تعيين أي واجبات أو مهام لك حتى الآن.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {assignments.map(assignment => {
            const statusInfo = getStatusInfo(assignment);
            const StatusIcon = statusInfo.icon;
            
            return (
              <Card 
                key={assignment.id} 
                className="hover:shadow-lg transition-all cursor-pointer border-slate-100 flex flex-col"
                onClick={() => {
                  const attempt = attempts[assignment.id];
                  if (attempt?.status === 'completed' || attempt?.status === 'late') {
                    navigate(`/student/assignment-result/${assignment.id}`);
                  } else {
                    navigate(`/student/assignment/${assignment.id}`);
                  }
                }}
              >
                <CardContent className="p-6 flex flex-col h-full relative">
                  <div className={`absolute top-4 end-4 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 ${statusInfo.color}`}>
                    <StatusIcon className="w-3.5 h-3.5" />
                    {statusInfo.label}
                  </div>
                  
                  <div className="w-12 h-12 bg-primary-50 rounded-xl flex items-center justify-center mb-4">
                    <BookOpen className="w-6 h-6 text-primary-600" />
                  </div>
                  
                  <h3 className="text-xl font-bold font-cairo text-slate-900 mb-2 mt-4">{assignment.title}</h3>
                  <p className="text-slate-500 text-sm line-clamp-2 mb-6 flex-1">
                    {assignment.description || (isEn ? 'No description available' : 'لا يوجد وصف متاح')}
                  </p>
                  
                  <div className="space-y-2 mt-auto">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">{isEn ? 'Questions:' : 'الأسئلة:'}</span>
                      <span className="font-bold text-slate-800">
                        {assignment.totalQuestions} {isEn ? 'questions' : 'سؤال'}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">{isEn ? 'Score:' : 'الدرجة:'}</span>
                      <span className="font-bold text-slate-800">
                        {assignment.totalMarks} {isEn ? 'pts' : 'نقطة'}
                      </span>
                    </div>
                    {(() => {
                      const dueDate = parseSafeDate(assignment.dueAt);
                      return dueDate ? (
                        <div className="flex justify-between text-sm">
                          <span className="text-slate-500">{isEn ? 'Due:' : 'التسليم:'}</span>
                          <span className="font-bold text-slate-800">
                            {format(dueDate, 'PP', { locale: isEn ? enUS : ar })}
                          </span>
                        </div>
                      ) : null;
                    })()}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
