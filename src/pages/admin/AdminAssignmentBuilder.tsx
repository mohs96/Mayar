import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { assignmentService } from '../../services/assignmentService';
import { questionBankService } from '../../services/questionBankService';
import { studentService } from '../../services/studentService';
import { useAuthStore } from '../../store/authStore';
import { Question } from '../../types';
import { Assignment, AssignmentTarget } from '../../types/assignment';
import { Loader2, Save, ArrowRight, Target, Users, AlertTriangle } from 'lucide-react';
import { Timestamp } from 'firebase/firestore';
import { parseSafeDate } from '../../lib/dateUtils';

function toDateTimeLocalString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminAssignmentBuilder() {
  const { id: editAssignmentId } = useParams<{ id: string }>();
  const isEditMode = Boolean(editAssignmentId);
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // Data State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [status, setStatus] = useState<Assignment['status']>('published');
  
  const [targetType, setTargetType] = useState<'all' | 'group' | 'academicYear'>('all');
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [groups, setGroups] = useState<any[]>([]);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [selectedQuestions, setSelectedQuestions] = useState<Question[]>([]);

  const [totalMarks, setTotalMarks] = useState(10);
  const [passingScore, setPassingScore] = useState(50);
  const [dueAtDate, setDueAtDate] = useState('');
  const [allowLate, setAllowLate] = useState(false);
  
  useEffect(() => {
    loadPrerequisites();
  }, [editAssignmentId]);

  async function loadPrerequisites() {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [g, qs] = await Promise.all([
        studentService.getGroups(),
        questionBankService.getQuestions(),
      ]);
      setGroups(g);
      setQuestions(qs);

      if (editAssignmentId) {
        const [existing, existingTargets] = await Promise.all([
          assignmentService.getAssignment(editAssignmentId),
          assignmentService.getAssignmentTargets(editAssignmentId),
        ]);
        if (!existing) {
          setErrorMsg('الواجب المطلوب غير موجود.');
        } else {
          setTitle(existing.title || '');
          setDescription(existing.description || '');
          setInstructions(existing.instructions || '');
          setStatus(existing.status || 'published');
          setTotalMarks(existing.totalMarks || 10);
          setPassingScore(existing.passingScore || 50);
          setAllowLate(Boolean(existing.allowLateSubmission));

          const parsedDue = parseSafeDate(existing.dueAt);
          if (parsedDue) {
            setDueAtDate(toDateTimeLocalString(parsedDue));
          }

          if (Array.isArray(existing.questionIds) && existing.questionIds.length > 0) {
            const qIdSet = new Set(existing.questionIds);
            setSelectedQuestions(qs.filter(q => qIdSet.has(q.id)));
          }

          if (existingTargets.length > 0) {
            const firstType = existingTargets[0].targetType;
            if (firstType === 'group') {
              setTargetType('group');
              setTargetIds(existingTargets.map(t => t.targetId).filter(Boolean));
            } else {
              setTargetType('all');
              setTargetIds([]);
            }
          }
        }
      }
    } catch (e: any) {
      console.error(e);
      setErrorMsg(e?.message || 'تعذر تحميل بيانات الواجب');
    } finally {
      setIsLoading(false);
    }
  }

  const handleSave = async () => {
    if (!user) return;
    if (!title.trim()) {
      setErrorMsg('يرجى إدخال عنوان الواجب.');
      setStep(1);
      return;
    }
    if (selectedQuestions.length === 0) {
      setErrorMsg('يرجى اختيار سؤال واحد على الأقل.');
      setStep(3);
      return;
    }

    setErrorMsg(null);
    setIsSaving(true);
    try {
      const targets: Omit<AssignmentTarget, 'id' | 'assignmentId' | 'createdAt'>[] = [];
      if (targetType === 'all' || targetIds.length === 0) {
        targets.push({ targetType: 'all', targetId: 'all' });
      } else {
        targetIds.forEach(id => {
          targets.push({ targetType, targetId: id });
        });
      }

      let dueAt: any = undefined;
      if (dueAtDate) {
        const parsed = new Date(dueAtDate);
        if (!Number.isNaN(parsed.getTime())) {
          dueAt = Timestamp.fromDate(parsed);
        }
      }

      if (isEditMode && editAssignmentId) {
        await assignmentService.updateAssignment(
          editAssignmentId,
          {
            title: title.trim(),
            description: description.trim(),
            instructions: instructions.trim(),
            questionIds: selectedQuestions.map(q => q.id),
            totalQuestions: selectedQuestions.length,
            totalMarks: Number(totalMarks) || 10,
            passingScore: Number(passingScore) || 50,
            allowLateSubmission: allowLate,
            status,
            dueAt,
          },
          targets,
          user.uid || user.id,
          user.role
        );
      } else {
        await assignmentService.createAssignment({
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
          createdBy: user.uid || user.id,
          createdByRole: user.role,
          type: 'questions',
          totalQuestions: selectedQuestions.length,
          totalMarks: Number(totalMarks) || 10,
          passingScore: Number(passingScore) || 50,
          allowLateSubmission: allowLate,
          showResultImmediately: true,
          showCorrectAnswers: true,
          allowRetake: false,
          maxAttempts: 1,
          status,
          dueAt,
        }, targets, selectedQuestions);
      }
      
      navigate('/admin/assignments');
    } catch (e: any) {
      console.error(e);
      setErrorMsg(e?.message || 'حدث خطأ أثناء حفظ الواجب');
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const renderStep1 = () => (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">عنوان الواجب</label>
        <input type="text" value={title} onChange={e => setTitle(e.target.value)} className="w-full p-3 border border-slate-300 rounded-lg" placeholder="مثال: واجب الفصل الأول" />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">الوصف المقتضب</label>
        <textarea value={description} onChange={e => setDescription(e.target.value)} className="w-full p-3 border border-slate-300 rounded-lg h-24" />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">التعليمات (اختياري)</label>
        <textarea value={instructions} onChange={e => setInstructions(e.target.value)} className="w-full p-3 border border-slate-300 rounded-lg h-24" placeholder="تعليمات تظهر للطالب قبل البدء" />
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <label className={`cursor-pointer p-4 border-2 rounded-xl flex items-center gap-3 ${targetType === 'all' ? 'border-primary-600 bg-primary-50' : 'border-slate-200'}`}>
          <input type="radio" name="target" checked={targetType === 'all'} onChange={() => {setTargetType('all'); setTargetIds([]);}} className="hidden" />
          <Users className="w-6 h-6 text-primary-600" />
          <span className="font-bold">جميع الطلاب</span>
        </label>
        <label className={`cursor-pointer p-4 border-2 rounded-xl flex items-center gap-3 ${targetType === 'group' ? 'border-primary-600 bg-primary-50' : 'border-slate-200'}`}>
          <input type="radio" name="target" checked={targetType === 'group'} onChange={() => {setTargetType('group'); setTargetIds([]);}} className="hidden" />
          <Target className="w-6 h-6 text-primary-600" />
          <span className="font-bold">مجموعات محددة</span>
        </label>
      </div>

      {targetType === 'group' && (
        <div className="p-4 border rounded-xl bg-slate-50 space-y-2">
          <p className="font-medium text-slate-700 mb-2">اختر المجموعات:</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {groups.map(g => (
              <label key={g.id} className="flex items-center gap-2">
                <input type="checkbox" checked={targetIds.includes(g.id)} onChange={(e) => {
                  if (e.target.checked) setTargetIds([...targetIds, g.id]);
                  else setTargetIds(targetIds.filter(id => id !== g.id));
                }} />
                {g.name}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-slate-50 p-4 rounded-xl border border-slate-200">
        <span className="font-bold">تم اختيار ({selectedQuestions.length}) أسئلة</span>
      </div>
      <div className="grid grid-cols-1 gap-3 max-h-96 overflow-y-auto pr-2">
        {questions.length === 0 ? (
          <p className="text-center text-slate-500 py-8 text-sm">لا توجد أسئلة متاحة في بنك الأسئلة بعد.</p>
        ) : (
          questions.map(q => {
            const isSelected = selectedQuestions.find(sq => sq.id === q.id);
            return (
              <label key={q.id} className={`p-4 border-2 rounded-xl flex items-start gap-4 cursor-pointer transition-colors ${isSelected ? 'border-primary-600 bg-primary-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <input type="checkbox" className="mt-1" checked={!!isSelected} onChange={(e) => {
                  if (e.target.checked) setSelectedQuestions([...selectedQuestions, q]);
                  else setSelectedQuestions(selectedQuestions.filter(sq => sq.id !== q.id));
                }} />
                <div className="flex-1">
                  <p className="text-sm font-medium line-clamp-2">{q.questionText}</p>
                  <div className="flex gap-2 mt-2">
                    <span className="text-xs px-2 py-0.5 bg-slate-200 rounded">{q.difficulty}</span>
                    <span className="text-xs px-2 py-0.5 bg-slate-200 rounded">{q.questionType}</span>
                  </div>
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className="space-y-4 max-w-xl mx-auto">
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">حالة الواجب</label>
        <select value={status} onChange={e => setStatus(e.target.value as Assignment['status'])} className="w-full p-3 border border-slate-300 rounded-lg bg-white">
          <option value="published">منشور للطلاب</option>
          <option value="draft">مسودة</option>
          <option value="closed">مغلق</option>
        </select>
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">الدرجة الكلية</label>
        <input type="number" value={totalMarks} onChange={e => setTotalMarks(Number(e.target.value))} className="w-full p-3 border border-slate-300 rounded-lg" />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">نسبة النجاح (%)</label>
        <input type="number" value={passingScore} onChange={e => setPassingScore(Number(e.target.value))} className="w-full p-3 border border-slate-300 rounded-lg" />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1">تاريخ الانتهاء (اختياري)</label>
        <input type="datetime-local" value={dueAtDate} onChange={e => setDueAtDate(e.target.value)} className="w-full p-3 border border-slate-300 rounded-lg" />
      </div>
      <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer">
        <input type="checkbox" checked={allowLate} onChange={e => setAllowLate(e.target.checked)} className="w-4 h-4 text-primary-600" />
        <span className="font-medium">السماح بالتسليم المتأخر</span>
      </label>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <button onClick={() => navigate('/admin/assignments')} className="w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-sm hover:bg-slate-50">
          <ArrowRight className="w-5 h-5 text-slate-600" />
        </button>
        <div>
          <h1 className="text-2xl font-bold font-cairo text-slate-900">
            {isEditMode ? 'تعديل الواجب الدراسي' : 'إنشاء واجب جديد'}
          </h1>
          <p className="text-slate-500 text-sm">اتبع الخطوات لبناء أو تعديل الواجب وتحديد المستهدفين</p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex justify-between items-center bg-white p-4 rounded-xl shadow-sm border border-slate-100">
        {[1, 2, 3, 4].map(s => (
          <div key={s} onClick={() => setStep(s)} className={`cursor-pointer flex items-center gap-2 ${step >= s ? 'text-primary-600' : 'text-slate-400'}`}>
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${step >= s ? 'bg-primary-100' : 'bg-slate-100'}`}>{s}</div>
            <span className="hidden md:inline font-medium">
              {s === 1 ? 'المعلومات' : s === 2 ? 'المستهدفون' : s === 3 ? 'الأسئلة' : 'الإعدادات'}
            </span>
            {s < 4 && <div className="w-8 md:w-16 h-0.5 bg-slate-200 mx-2"></div>}
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="p-6">
          {step === 1 && renderStep1()}
          {step === 2 && renderStep2()}
          {step === 3 && renderStep3()}
          {step === 4 && renderStep4()}

          <div className="mt-8 pt-6 border-t border-slate-100 flex justify-between">
            <Button variant="outline" onClick={() => setStep(prev => prev - 1)} disabled={step === 1 || isSaving}>السابق</Button>
            {step < 4 ? (
              <Button onClick={() => setStep(prev => prev + 1)}>التالي</Button>
            ) : (
              <Button variant="primary" onClick={handleSave} disabled={isSaving} className="gap-2">
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {isEditMode ? 'حفظ التعديلات' : 'حفظ ونشر الواجب'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
