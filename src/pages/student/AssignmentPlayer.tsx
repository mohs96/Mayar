import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { assignmentService } from '../../services/assignmentService';
import { Assignment, AssignmentAttempt } from '../../types/assignment';
import { Question } from '../../types';
import { Loader2, ArrowRight, ArrowLeft, CheckCircle, AlertTriangle } from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { parseJsonResponse } from '../../lib/api';
import { parseSafeDate } from '../../lib/dateUtils';
import { useTranslation, getLocalizedField } from '../../i18n';

export function AssignmentPlayer() {
  const { id: assignmentId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [attempt, setAttempt] = useState<AssignmentAttempt | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (user && assignmentId) {
      initAssignment();
    }
  }, [user, assignmentId]);

  async function initAssignment() {
    try {
      const aData = await assignmentService.getAssignment(assignmentId!);
      if (!aData) throw new Error('Assignment not found');
      setAssignment(aData);

      const now = new Date();
      const dueDate = parseSafeDate(aData.dueAt);
      if (dueDate && dueDate < now && !aData.allowLateSubmission) {
         navigate(`/student/assignment/${aData.id}`);
         return;
      }

      const studentUid = user!.uid || user!.id;
      let attData = await assignmentService.getStudentAttempt(assignmentId!, studentUid);
      
      if (!attData || attData.status !== 'in_progress') {
        if (attData && (attData.status === 'completed' || attData.status === 'late')) {
           navigate(`/student/assignment-result/${aData.id}`, { replace: true });
           return;
        }

        const newAtt: Omit<AssignmentAttempt, 'id'> = {
           assignmentId: aData.id,
           studentId: studentUid,
           status: 'in_progress',
           answers: {},
           correctAnswers: 0,
           wrongAnswers: 0,
           skippedQuestions: 0,
           earnedMarks: 0,
           totalMarks: aData.totalMarks,
           percentage: 0,
           passed: false,
           lateSubmission: Boolean(dueDate && dueDate < now),
           startedAt: new Date(),
        };
        const newId = await assignmentService.saveAttempt(newAtt);
        attData = { id: newId, ...newAtt };
      }

      setAttempt(attData);
      setAnswers(attData.answers || {});

      if (aData.questionIds && aData.questionIds.length > 0) {
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const res = await fetch(`/api/grading/assignments/${assignmentId}/questions`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (res.ok) {
            const qs = await parseJsonResponse(res);
            setQuestions(qs);
          } else {
             throw new Error(isEn ? 'Failed to load questions' : 'فشل تحميل الأسئلة');
          }
        }
      }
    } catch (error) {
      console.error(error);
      navigate('/student/assignments');
    } finally {
      setIsLoading(false);
    }
  }

  const handleAnswerChange = async (qId: string, answerId: string) => {
    if (!attempt || !assignment) return;
    
    const newAnswers = { ...answers, [qId]: answerId };
    setAnswers(newAnswers);

    try {
      await assignmentService.saveAttempt({
        ...attempt,
        answers: newAnswers
      });
    } catch (e) {
      console.error("Auto-save failed", e);
    }
  };

  const confirmAndSubmit = async () => {
    setShowConfirmModal(false);
    setSubmitError(null);
    setIsSubmitting(true);
    
    try {
       await assignmentService.submitAttempt(attempt!.id);
       navigate(`/student/assignment-result/${assignment!.id}`, { replace: true });
    } catch (error: any) {
       console.error(error);
       setSubmitError(error?.message || (isEn ? 'An error occurred while submitting the assignment. Please try again.' : 'حدث خطأ أثناء إرسال الواجب. يرجى المحاولة مرة أخرى.'));
       setIsSubmitting(false);
    }
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center bg-slate-50"><Loader2 className="w-12 h-12 animate-spin text-primary-600" /></div>;
  if (!assignment || !attempt || questions.length === 0) return <div className="text-center py-20 text-slate-500">{isEn ? 'No questions available for this assignment.' : 'لا توجد أسئلة متاحة لهذا الواجب.'}</div>;

  const currentQ = questions[currentIdx];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50 pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <h1 className="text-sm sm:text-lg font-bold font-cairo text-slate-900 line-clamp-1">{assignment.title}</h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowConfirmModal(true)}
              disabled={isSubmitting}
              className="min-h-[40px] h-10 px-3 sm:px-4 text-xs sm:text-sm"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (isEn ? 'Finish & Submit' : 'إنهاء وإرسال')}
            </Button>
          </div>
        </div>
        {submitError && (
          <div className="bg-rose-50 border-t border-rose-200 px-4 py-2 text-center text-xs font-bold text-rose-700 flex items-center justify-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-4xl mx-auto w-full p-3 sm:p-4 md:p-6 flex flex-col">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex-1 flex flex-col">
          <div className="p-3.5 sm:p-4 md:p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <span className="font-bold text-sm sm:text-base text-slate-700 tabular-nums">
              {isEn ? `Question ${currentIdx + 1} of ${questions.length}` : `السؤال ${currentIdx + 1} من ${questions.length}`}
            </span>
          </div>

          <div className="p-4 sm:p-6 md:p-8 flex-1 overflow-y-auto">
             <div className="prose prose-slate max-w-none mb-6 sm:mb-8 text-base sm:text-lg md:text-xl leading-relaxed text-slate-800">
                <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                  {getLocalizedField(currentQ.questionText, currentQ.questionTextEn, language)}
                </ReactMarkdown>
             </div>

             <div className="space-y-3">
               {currentQ.options?.map((opt, idx) => {
                 const isSelected = answers[currentQ.id] === opt;
                 const displayOpt = getLocalizedField(opt, currentQ.optionsEn?.[idx], language);
                 return (
                   <label
                     key={opt}
                     className={cn(
                       "flex items-start gap-3 sm:gap-4 p-3.5 sm:p-4 rounded-xl border-2 cursor-pointer transition-all",
                       isSelected 
                         ? "border-primary-600 bg-primary-50" 
                         : "border-slate-200 hover:border-primary-300 hover:bg-slate-50"
                     )}
                   >
                     <div className="pt-0.5 shrink-0">
                       <input 
                         type="radio" 
                         name={`q-${currentQ.id}`} 
                         className="w-5 h-5 text-primary-600 border-slate-300 focus:ring-primary-500" 
                         checked={isSelected}
                         onChange={() => handleAnswerChange(currentQ.id, opt)}
                       />
                     </div>
                     <div className="flex-1 min-w-0 prose prose-slate prose-sm sm:prose-base max-w-none text-slate-700">
                       <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                         {displayOpt}
                       </ReactMarkdown>
                     </div>
                   </label>
                 );
               })}
             </div>
          </div>

          <div className="p-3 sm:p-4 border-t border-slate-100 grid grid-cols-3 md:flex items-center justify-between gap-2 bg-white pb-safe">
            <Button
              variant="outline"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx(prev => prev - 1)}
              className="gap-1.5 min-h-[44px] h-11 text-xs sm:text-sm px-3 sm:px-5"
            >
              <ArrowRight className="w-4 h-4 shrink-0 ltr:rotate-180" />
              {isEn ? 'Previous' : 'السابق'}
            </Button>

            <span className="md:hidden text-center text-xs font-bold text-slate-500 tabular-nums">
              {currentIdx + 1} / {questions.length}
            </span>
            
            <div className="hidden md:flex gap-1 overflow-x-auto max-w-[50%]">
               {questions.map((q, idx) => (
                 <button
                   key={q.id}
                   onClick={() => setCurrentIdx(idx)}
                   className={cn(
                     "w-8 h-8 shrink-0 rounded-full text-xs font-bold transition-all",
                     currentIdx === idx ? "bg-slate-800 text-white" :
                     answers[q.id] ? "bg-primary-100 text-primary-700 hover:bg-primary-200" :
                     "bg-slate-100 text-slate-500 hover:bg-slate-200"
                   )}
                 >
                   {idx + 1}
                 </button>
               ))}
            </div>

            <Button
              variant={currentIdx === questions.length - 1 ? "primary" : "outline"}
              onClick={() => {
                if (currentIdx < questions.length - 1) {
                  setCurrentIdx(prev => prev + 1);
                } else {
                  setShowConfirmModal(true);
                }
              }}
              className="gap-1.5 min-h-[44px] h-11 text-xs sm:text-sm px-3 sm:px-5"
            >
              {currentIdx === questions.length - 1 ? (
                <>{isEn ? 'Finish' : 'إنهاء'} <CheckCircle className="w-4 h-4 shrink-0" /></>
              ) : (
                <>{isEn ? 'Next' : 'التالي'} <ArrowLeft className="w-4 h-4 shrink-0 ltr:rotate-180" /></>
              )}
            </Button>
          </div>
        </div>
      </main>

      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900">
              {isEn ? 'Confirm Assignment Submission' : 'تأكيد تسليم الواجب'}
            </h3>
            <p className="text-sm text-slate-600">
              {isEn ? (
                <>You answered <strong>{Object.keys(answers).length}</strong> out of <strong>{questions.length}</strong> questions. Do you want to finish and submit?</>
              ) : (
                <>أجبت عن <strong>{Object.keys(answers).length}</strong> من أصل <strong>{questions.length}</strong> أسئلة. هل تريد إنهاء الواجب وإرسال الإجابات؟</>
              )}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
              <Button variant="outline" onClick={() => setShowConfirmModal(false)} disabled={isSubmitting} className="min-h-[44px] w-full sm:w-auto">
                {isEn ? 'Back to Review' : 'العودة للمراجعة'}
              </Button>
              <Button onClick={confirmAndSubmit} disabled={isSubmitting} className="min-h-[44px] w-full sm:w-auto bg-success-600 hover:bg-success-700">
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (isEn ? 'Yes, Submit' : 'نعم، تسليم الواجب')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
