import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { questionBankService } from '../../services/questionBankService';
import { hierarchyService } from '../../services/hierarchyService';
import { curriculumService } from '../../services/curriculumService';
import {
  Question,
  QuestionType,
  Difficulty,
  Country,
  EducationalStage,
  GradeLevel,
  AcademicBranch,
  Subject,
  Chapter,
} from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { ArrowRight, Save, Loader2, Plus, Trash2, UploadCloud } from 'lucide-react';

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'multiple_choice', label: 'الاختيار من متعدد (MCQ)' },
  { value: 'true_false', label: 'صح وخطأ' },
  { value: 'fill_blank', label: 'أكمل الفراغ / إجابة قصيرة' },
  { value: 'numerical', label: 'إجابة رقمية محددة' },
  { value: 'definition', label: 'التعريفات والمصطلحات' },
  { value: 'essay', label: 'الأسئلة المقالية' },
  { value: 'math_problem', label: 'مسألة رياضية (مع خطوات)' },
  { value: 'proof', label: 'البرهان والتعليل' },
  { value: 'matching', label: 'المطابقة (وصل العمودين)' },
  { value: 'ordering', label: 'الترتيب التسلسلي' },
  { value: 'image_response', label: 'إجابة مرفقة بالصور والرسوم' },
  { value: 'handwritten', label: 'حل ورقي بخط اليد (مركز التصحيح)' },
];

export function AdminQuestionEditor() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(isEdit);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [countries, setCountries] = useState<Country[]>([]);
  const [stages, setStages] = useState<EducationalStage[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  const [formData, setFormData] = useState<Partial<Question>>({
    questionText: '',
    questionType: 'multiple_choice',
    difficulty: 'medium',
    status: 'published',
    countryId: 'iq',
    stageId: '',
    gradeId: '',
    branchId: '',
    subjectId: '',
    chapterId: '',
    topic: '',
    defaultMarks: 10,
    options: ['', '', '', ''],
    matchingPairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    orderingItems: ['', '', ''],
    acceptedAnswers: [],
    rubricSteps: [{ stepTitle: 'الخطوة الأولى: كتابة القانون أو المعطيات', marks: 5 }],
    requiresPaperUpload: false,
    correctAnswer: '',
    solution: '',
    explanation: '',
    hints: [''],
    isMinisterial: false,
    sourceYear: 2024,
    sourceRound: 'first',
    tags: [],
  });

  useEffect(() => {
    async function loadMeta() {
      const [cList, chList, brList] = await Promise.all([
        hierarchyService.getCountries(),
        curriculumService.getChapters(true),
        hierarchyService.getBranches('iq'),
      ]);
      setCountries(cList);
      setChapters(chList);
      setBranches(brList);

      const stList = await hierarchyService.getStages('iq', 'iq-public');
      setStages(stList);
      const grList = await hierarchyService.getGrades(undefined, 'iq');
      setGrades(grList);
      const subList = await hierarchyService.getSubjects({ countryId: 'iq' });
      setSubjects(subList);
    }
    loadMeta();

    if (isEdit && id) {
      questionBankService.getQuestion(id).then(q => {
        if (q) {
          setFormData({
            ...q,
            options: q.options?.length ? q.options : ['', '', '', ''],
            matchingPairs: q.matchingPairs?.length ? q.matchingPairs : [{ left: '', right: '' }, { left: '', right: '' }],
            orderingItems: q.orderingItems?.length ? q.orderingItems : ['', '', ''],
            acceptedAnswers: q.acceptedAnswers || [],
            rubricSteps: q.rubricSteps?.length ? q.rubricSteps : [{ stepTitle: '', marks: 5 }],
            hints: q.hints?.length ? q.hints : [''],
          });
        }
        setIsLoading(false);
      });
    }
  }, [isEdit, id]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else if (type === 'number') {
      setFormData(prev => ({ ...prev, [name]: Number(value) }));
    } else {
      setFormData(prev => {
        const next = { ...prev, [name]: value };
        if (name === 'questionType') {
          if (value === 'true_false' && !['صح', 'خطأ'].includes(String(prev.correctAnswer))) {
            next.correctAnswer = 'صح';
          }
          if (value === 'handwritten' || value === 'image_response') {
            next.requiresPaperUpload = true;
          }
        }
        return next;
      });
    }
  };

  const handleOptionChange = (index: number, value: string) => {
    const newOptions = [...(formData.options || [])];
    const wasSelected = formData.correctAnswer === newOptions[index] && newOptions[index] !== '';
    newOptions[index] = value;
    setFormData(prev => ({
      ...prev,
      options: newOptions,
      correctAnswer: wasSelected ? value : prev.correctAnswer,
    }));
  };

  const handleMatchingChange = (idx: number, side: 'left' | 'right', val: string) => {
    const pairs = [...(formData.matchingPairs || [])];
    pairs[idx] = { ...pairs[idx], [side]: val };
    setFormData(prev => ({ ...prev, matchingPairs: pairs }));
  };

  const handleOrderingChange = (idx: number, val: string) => {
    const items = [...(formData.orderingItems || [])];
    items[idx] = val;
    setFormData(prev => ({ ...prev, orderingItems: items }));
  };

  const handleRubricChange = (idx: number, field: 'stepTitle' | 'marks', val: any) => {
    const steps = [...(formData.rubricSteps || [])];
    steps[idx] = { ...steps[idx], [field]: field === 'marks' ? Number(val) : val };
    setFormData(prev => ({ ...prev, rubricSteps: steps }));
  };

  const handleHintChange = (index: number, value: string) => {
    const newHints = [...(formData.hints || [])];
    newHints[index] = value;
    setFormData(prev => ({ ...prev, hints: newHints }));
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!formData.questionText?.trim()) {
      setErrorMsg('يرجى إدخال نص السؤال');
      return;
    }

    setIsSaving(true);
    try {
      const qType = formData.questionType as QuestionType;
      const cleanMatching = (formData.matchingPairs || []).filter(p => p.left.trim() && p.right.trim());
      const cleanOrdering = (formData.orderingItems || []).filter(s => s.trim());
      const cleanOptions = (formData.options || []).filter(o => o.trim());
      const cleanRubric = (formData.rubricSteps || []).filter(s => s.stepTitle.trim());

      let computedCorrect: string | string[] = formData.correctAnswer || '';
      if (qType === 'ordering') {
        computedCorrect = cleanOrdering;
      } else if (qType === 'matching') {
        computedCorrect = cleanMatching.map(p => `${p.left}=>${p.right}`);
      }

      const payload: Omit<Question, 'id' | 'createdAt' | 'updatedAt'> = {
        questionText: formData.questionText.trim(),
        questionType: qType,
        difficulty: (formData.difficulty as Difficulty) || 'medium',
        status: (formData.status as any) || 'published',
        countryId: formData.countryId || 'iq',
        stageId: formData.stageId || undefined,
        gradeId: formData.gradeId || undefined,
        branchId: formData.branchId || undefined,
        subjectId: formData.subjectId || undefined,
        chapterId: formData.chapterId || undefined,
        topic: formData.topic || 'رياضيات عام',
        defaultMarks: Number(formData.defaultMarks || 10),
        options: qType === 'multiple_choice' ? cleanOptions : undefined,
        matchingPairs: qType === 'matching' ? cleanMatching : undefined,
        orderingItems: qType === 'ordering' ? cleanOrdering : undefined,
        acceptedAnswers: (formData.acceptedAnswers || []).map(s => s.trim()).filter(Boolean),
        rubricSteps: cleanRubric.length > 0 ? cleanRubric : undefined,
        requiresPaperUpload: Boolean(formData.requiresPaperUpload),
        correctAnswer: computedCorrect,
        solution: formData.solution || '',
        explanation: formData.explanation || '',
        hints: (formData.hints || []).map(h => h.trim()).filter(Boolean),
        tags: formData.tags || [],
        isMinisterial: Boolean(formData.isMinisterial),
        sourceYear: formData.isMinisterial ? Number(formData.sourceYear || 2024) : undefined,
        sourceRound: formData.isMinisterial ? (formData.sourceRound || 'first') : undefined,
      };

      if (isEdit && id) {
        await questionBankService.updateQuestion(id, payload);
      } else {
        await questionBankService.addQuestion(payload);
      }
      navigate('/admin/questions');
    } catch (error) {
      console.error(error);
      setErrorMsg('حدث خطأ أثناء حفظ السؤال. يرجى المحاولة مرة أخرى.');
    } finally {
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

  const qType = formData.questionType || 'multiple_choice';
  const showRubric = ['essay', 'math_problem', 'proof', 'definition', 'image_response', 'handwritten', 'WORKED_SOLUTION', 'PROOF'].includes(qType);

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate('/admin/questions')} className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors border border-slate-200">
            <ArrowRight className="w-5 h-5 text-slate-600" />
          </button>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">
            {isEdit ? 'تعديل السؤال' : 'إضافة سؤال جديد'}
          </h1>
        </div>
        <Button onClick={handleSave} disabled={isSaving} className="gap-2">
          {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          حفظ السؤال
        </Button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">إغلاق</button>
        </div>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>التصنيف والنوع</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">نوع السؤال</label>
                <select name="questionType" value={qType} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none text-slate-700 bg-white">
                  {QUESTION_TYPES.map(qt => (
                    <option key={qt.value} value={qt.value}>{qt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">مستوى الصعوبة</label>
                <select name="difficulty" value={formData.difficulty} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none text-slate-700 bg-white">
                  <option value="easy">سهل</option>
                  <option value="medium">متوسط</option>
                  <option value="hard">صعب</option>
                  <option value="very_hard">صعب جداً (تميز)</option>
                </select>
              </div>
              <Input label="الدرجة الافتراضية" type="number" name="defaultMarks" value={String(formData.defaultMarks || 10)} onChange={handleChange} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الدولة</label>
                <select name="countryId" value={formData.countryId || 'iq'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  {countries.map(c => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">المرحلة / الصف</label>
                <select name="gradeId" value={formData.gradeId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">كل الصفوف</option>
                  {grades.map(g => <option key={g.id} value={g.id}>{g.nameAr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الفرع</label>
                <select name="branchId" value={formData.branchId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">عام / الكل</option>
                  {branches.map(b => <option key={b.id} value={b.id}>{b.nameAr}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">المادة / الفصل</label>
                <select name="chapterId" value={formData.chapterId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">اختر الفصل...</option>
                  {chapters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </div>
              <Input label="الموضوع" name="topic" value={formData.topic || ''} onChange={handleChange} placeholder="مثال: التكامل المحدد" />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الحالة</label>
                <select name="status" value={formData.status} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="published">منشور</option>
                  <option value="draft">مسودة</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" name="isMinisterial" checked={!!formData.isMinisterial} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-700">سؤال وزاري رسمي</span>
              </label>

              {formData.isMinisterial && (
                <div className="flex items-center gap-3">
                  <Input name="sourceYear" type="number" value={String(formData.sourceYear || 2024)} onChange={handleChange} className="w-24 h-9" />
                  <select name="sourceRound" value={formData.sourceRound || 'first'} onChange={handleChange} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm">
                    <option value="first">الدور الأول</option>
                    <option value="second">الدور الثاني</option>
                    <option value="third">الدور الثالث</option>
                    <option value="preliminary">التمهيدي</option>
                    <option value="supplementary">التكميلي</option>
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer mr-auto">
                <input type="checkbox" name="requiresPaperUpload" checked={!!formData.requiresPaperUpload} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-700 flex items-center gap-1">
                  <UploadCloud className="w-4 h-4 text-primary-600" /> يتطلب رفع ورقة حل / صورة
                </span>
              </label>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">نص السؤال (يدعم Markdown ومعادلات KaTeX مثل $x^2$)</label>
              <textarea
                name="questionText"
                value={formData.questionText}
                onChange={handleChange}
                className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[140px]"
                dir="auto"
              />
            </div>
          </CardContent>
        </Card>

        {qType === 'multiple_choice' && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>خيارات الاختيار من متعدد</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, options: [...(p.options || []), ''] }))}>
                <Plus className="w-4 h-4 ml-1" /> إضافة خيار
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.options?.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-600 shrink-0">{idx + 1}</div>
                  <Input value={opt} onChange={e => handleOptionChange(idx, e.target.value)} className="flex-1" placeholder={`الخيار ${idx + 1}`} />
                  <label className="flex items-center gap-2 shrink-0 cursor-pointer">
                    <input
                      type="radio"
                      name="correctAnswerMcq"
                      checked={formData.correctAnswer === opt && opt !== ''}
                      onChange={() => setFormData(prev => ({ ...prev, correctAnswer: opt }))}
                      className="w-4 h-4 text-success-600"
                    />
                    <span className="text-sm text-slate-700 font-medium">صحيح</span>
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {qType === 'true_false' && (
          <Card>
            <CardHeader><CardTitle>الإجابة الصحيحة (صح / خطأ)</CardTitle></CardHeader>
            <CardContent className="flex gap-4">
              {['صح', 'خطأ'].map(opt => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setFormData(p => ({ ...p, correctAnswer: opt }))}
                  className={`flex-1 py-3 rounded-xl border-2 font-bold transition-all ${
                    formData.correctAnswer === opt ? 'border-success-500 bg-success-50 text-success-800' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </CardContent>
          </Card>
        )}

        {(qType === 'numerical' || qType === 'fill_blank') && (
          <Card>
            <CardHeader><CardTitle>الإجابة المعتمدة والبدائل المقبولة</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Input label="الإجابة الصحيحة الأساسية" name="correctAnswer" value={String(formData.correctAnswer || '')} onChange={handleChange} />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">صيغ بديلة مقبولة (افصل بينها بفاصلة `،` أو `,`)</label>
                <Input
                  value={(formData.acceptedAnswers || []).join(', ')}
                  onChange={e => setFormData(p => ({ ...p, acceptedAnswers: e.target.value.split(/[,،]/).map(s => s.trim()) }))}
                  placeholder="مثال: 12, 12.0, اثنا عشر"
                />
              </div>
            </CardContent>
          </Card>
        )}

        {qType === 'matching' && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>أزواج المطابقة (العمود أ ↔ العمود ب)</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, matchingPairs: [...(p.matchingPairs || []), { left: '', right: '' }] }))}>
                <Plus className="w-4 h-4 ml-1" /> إضافة زوج
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.matchingPairs?.map((pair, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <Input placeholder={`العنصر ${idx + 1} (العمود أ)`} value={pair.left} onChange={e => handleMatchingChange(idx, 'left', e.target.value)} />
                  <div className="flex gap-2">
                    <Input placeholder={`المطابق الصحيح ${idx + 1} (العمود ب)`} value={pair.right} onChange={e => handleMatchingChange(idx, 'right', e.target.value)} className="flex-1" />
                    <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, matchingPairs: p.matchingPairs?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {qType === 'ordering' && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>عناصر الترتيب الصحيح (من الأول إلى الأخير)</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, orderingItems: [...(p.orderingItems || []), ''] }))}>
                <Plus className="w-4 h-4 ml-1" /> إضافة خطوة
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.orderingItems?.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-full bg-primary-50 text-primary-700 font-bold flex items-center justify-center shrink-0">{idx + 1}</span>
                  <Input value={item} onChange={e => handleOrderingChange(idx, e.target.value)} className="flex-1" placeholder={`الخطوة رقم ${idx + 1}`} />
                  <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, orderingItems: p.orderingItems?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {showRubric && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>توزيع الدرجات والخطوات النموذجية (Rubric)</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, rubricSteps: [...(p.rubricSteps || []), { stepTitle: '', marks: 2 }] }))}>
                <Plus className="w-4 h-4 ml-1" /> إضافة خطوة معيارية
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.rubricSteps?.map((step, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <Input value={step.stepTitle} onChange={e => handleRubricChange(idx, 'stepTitle', e.target.value)} className="flex-1" placeholder="وصف الخطوة المطلوبة من الطالب" />
                  <Input type="number" value={String(step.marks)} onChange={e => handleRubricChange(idx, 'marks', e.target.value)} className="w-24" />
                  <span className="text-xs text-slate-500">درجة</span>
                  <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, rubricSteps: p.rubricSteps?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>الحل النموذجي والتفسير والتلميحات</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">الحل التفصيلي النموذجي (Markdown + LaTeX)</label>
              <textarea
                name="solution"
                value={formData.solution}
                onChange={handleChange}
                className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[140px]"
                dir="auto"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">التعليل العلمي / التوضيح التربوي</label>
              <textarea
                name="explanation"
                value={formData.explanation || ''}
                onChange={handleChange}
                className="w-full p-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none h-20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">تلميحات للطالب</label>
              <div className="space-y-2">
                {formData.hints?.map((hint, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input value={hint} onChange={e => handleHintChange(idx, e.target.value)} className="flex-1" placeholder="أضف تلميحاً..." />
                    <Button variant="outline" onClick={() => setFormData(p => ({ ...p, hints: p.hints?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" onClick={() => setFormData(p => ({ ...p, hints: [...(p.hints || []), ''] }))} className="gap-2 text-sm">
                  <Plus className="w-4 h-4" /> إضافة تلميح
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
