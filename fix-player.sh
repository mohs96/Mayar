#!/bin/bash
cat << 'INNER' > src/pages/student/AssignmentPlayer.tsx
import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { assignmentService } from '../../services/assignmentService';
import { questionBankService } from '../../services/questionBankService';
import { Assignment, AssignmentAttempt } from '../../types/assignment';
import { Question } from '../../types';
import { Loader2, Clock, ArrowRight, ArrowLeft, CheckCircle } from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

export function AssignmentPlayer() {
  const { id: assignmentId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [attempt, setAttempt] = useState<AssignmentAttempt | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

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
      if (aData.dueAt && aData.dueAt.toDate() < now && !aData.allowLateSubmission) {
         navigate(`/student/assignment/${aData.id}`);
         return;
      }

      let attData = await assignmentService.getStudentAttempt(assignmentId!, (user as any).id);
      
      if (!attData || attData.status !== 'in_progress') {
        if (attData && (attData.status === 'completed' || attData.status === 'late')) {
           navigate(`/student/assignment-result/${attData.id}`, { replace: true });
           return;
        }

        const newAtt: Omit<AssignmentAttempt, 'id'> = {
           assignmentId: aData.id,
           studentId: (user as any).id,
           status: 'in_progress',
           answers: {},
           correctAnswers: 0,
           wrongAnswers: 0,
           skippedQuestions: 0,
           earnedMarks: 0,
           totalMarks: aData.totalMarks,
           percentage: 0,
           passed: false,
           lateSubmission: aData.dueAt && aData.dueAt.toDate() < now ? true : false,
           startedAt: new Date(),
        };
        const newId = await assignmentService.saveAttempt(newAtt);
        attData = { id: newId, ...newAtt };
      }

      setAttempt(attData);
      setAnswers(attData.answers || {});

      if (aData.questionIds && aData.questionIds.length > 0) {
        const qs: Question[] = [];
        for (const qId of aData.questionIds) {
           const q = await questionBankService.getQuestion(qId);
           if (q) qs.push(q);
        }
        setQuestions(qs);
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

  const handleManualSubmit = async () => {
    if (!window.confirm('هل أنت متأكد من إنهاء الواجب وإرسال الإجابات؟')) return;
    setIsSubmitting(true);
    
    try {
       await assignmentService.submitAttempt(attempt!.id);
       navigate(`/student/assignment-result/${assignment!.id}`, { replace: true });
    } catch (error) {
       console.error(error);
       alert('حدث خطأ أثناء الإرسال');
       setIsSubmitting(false);
    }
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center bg-slate-50"><Loader2 className="w-12 h-12 animate-spin text-primary-600" /></div>;
  if (!assignment || !attempt || questions.length === 0) return <div className="text-center py-20 text-slate-500">حدث خطأ في تحميل بيانات الواجب.</div>;

  const currentQ = questions[currentIdx];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-bold font-cairo text-slate-900 line-clamp-1">{assignment.title}</h1>
          </div>
          <div className="flex items-center gap-4">
            <Button
              variant="primary"
              size="sm"
              onClick={handleManualSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'إنهاء وإرسال'}
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl mx-auto w-full p-4 md:p-6 flex flex-col">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex-1 flex flex-col">
          <div className="p-4 md:p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <span className="font-bold text-slate-700">السؤال {currentIdx + 1} من {questions.length}</span>
          </div>

          <div className="p-4 md:p-8 flex-1 overflow-y-auto">
             <div className="prose prose-slate max-w-none mb-8 text-lg md:text-xl leading-relaxed text-slate-800">
                <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                  {currentQ.questionText}
                </ReactMarkdown>
             </div>

             <div className="space-y-3">
               {currentQ.options?.map((opt, i) => {
                 const isSelected = answers[currentQ.id] === opt;
                 return (
                   <label
                     key={opt}
                     className={cn(
                       "flex items-start gap-4 p-4 rounded-xl border-2 cursor-pointer transition-all",
                       isSelected 
                         ? "border-primary-600 bg-primary-50" 
                         : "border-slate-200 hover:border-primary-300 hover:bg-slate-50"
                     )}
                   >
                     <div className="pt-0.5">
                       <input 
                         type="radio" 
                         name={`q-${currentQ.id}`} 
                         className="w-5 h-5 text-primary-600 border-slate-300 focus:ring-primary-500" 
                         checked={isSelected}
                         onChange={() => handleAnswerChange(currentQ.id, opt)}
                       />
                     </div>
                     <div className="flex-1 prose prose-slate max-w-none text-slate-700">
                       <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                         {opt}
                       </ReactMarkdown>
                     </div>
                   </label>
                 )
               })}
             </div>
          </div>

          <div className="p-4 border-t border-slate-100 flex items-center justify-between bg-white">
            <Button
              variant="outline"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx(prev => prev - 1)}
              className="gap-2"
            >
              <ArrowRight className="w-4 h-4" />
              السابق
            </Button>
            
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
                  handleManualSubmit();
                }
              }}
              className="gap-2"
            >
              {currentIdx === questions.length - 1 ? (
                <>إنهاء <CheckCircle className="w-4 h-4" /></>
              ) : (
                <>التالي <ArrowLeft className="w-4 h-4" /></>
              )}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
INNER
