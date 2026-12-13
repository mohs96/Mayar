import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { examService } from '../../services/examService';
import { questionBankService } from '../../services/questionBankService';
import { questionGeneratorService } from '../../services/questionGeneratorService';
import { hierarchyService } from '../../services/hierarchyService';
import { curriculumService } from '../../services/curriculumService';
import {
  Exam,
  Question,
  ExamVariant,
  Country,
  GradeLevel,
  AcademicBranch,
  Chapter,
  QuestionType,
} from '../../types';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PrintablePaperExam } from '../../components/admin/PrintablePaperExam';
import {
  ArrowRight,
  Save,
  Loader2,
  Wand2,
  Plus,
  Trash2,
  Printer,
  Shuffle,
  Search,
  CheckCircle2,
  FileText,
} from 'lucide-react';

type QuestionWithMarks = Question & { customMarks: number };

export function AdminExamEditor() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(isEdit);
  const [isSaving, setIsSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [countries, setCountries] = useState<Country[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  const [formData, setFormData] = useState<Partial<Exam>>({
    title: '',
    description: '',
    instructions: 'أجب عن جميع الأسئلة بتركيز، وتأكد من مراجعة خطواتك قبل الاعتماد.',
    type: 'comprehensive',
    deliveryMode: 'electronic',
    creationMode: 'auto',
    countryId: 'iq',
    gradeId: '',
    branchId: '',
    chapterId: '',
    difficulty: 'medium',
    questionCount: 10,
    durationMinutes: 45,
    totalMarks: 100,
    passingScore: 50,
    modelsCount: 1,
    variants: [],
    randomizeQuestions: true,
    randomizeOptions: true,
    showResultImmediately: true,
    showResultTiming: 'immediate',
    showCorrectAnswers: true,
    allowRetake: true,
    maxAttempts: 3,
    allowConnectionRecovery: true,
    includeMinisterial: true,
    includePractice: true,
    paperExamConfig: {
      ministryHeader: 'جمهورية العراق - وزارة التربية',
      schoolName: 'منصة مِعيار التعليمية',
      academicYear: '2025 - 2026',
      notes: '',
    },
    status: 'draft',
  });

  const [selectedQuestions, setSelectedQuestions] = useState<QuestionWithMarks[]>([]);
  const [genDifficulty, setGenDifficulty] = useState({ easy: 30, medium: 40, hard: 30, very_hard: 0 });
  const [allowedTypes, setAllowedTypes] = useState<QuestionType[]>([]);
  const [sourceFilter, setSourceFilter] = useState<'both' | 'ministerial' | 'practice'>('both');
  const [isGenerating, setIsGenerating] = useState(false);

  // Manual Bank Picker State
  const [showManualPicker, setShowManualPicker] = useState(false);
  const [bankQuestions, setBankQuestions] = useState<Question[]>([]);
  const [bankSearch, setBankSearch] = useState('');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [previewVariant, setPreviewVariant] = useState('A');

  useEffect(() => {
    async function loadMeta() {
      const [cList, grList, brList, chList] = await Promise.all([
        hierarchyService.getCountries(),
        hierarchyService.getGrades(undefined, 'iq'),
        hierarchyService.getBranches('iq'),
        curriculumService.getChapters(true),
      ]);
      setCountries(cList);
      setGrades(grList);
      setBranches(brList);
      setChapters(chList);
    }
    loadMeta();

    if (isEdit && id) {
      loadExam();
    }
  }, [isEdit, id]);

  async function loadExam() {
    try {
      const exam = await examService.getExam(id!);
      if (exam) {
        setFormData(exam);
        const eqData = await examService.getExamQuestionsWithKeysForPrint(id!);
        setSelectedQuestions(
          eqData.map(e => ({
            ...e.question,
            customMarks: Number(e.examQuestion.marks || e.question.defaultMarks || 10),
          }))
        );
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: type === 'number' ? Number(value) : value }));
    }
  };

  const syncTotalMarks = (list: QuestionWithMarks[]) => {
    const sum = list.reduce((s, q) => s + Number(q.customMarks || 0), 0);
    setFormData(prev => ({ ...prev, totalMarks: sum, questionCount: list.length }));
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const questions = await questionGeneratorService.generateTest({
        countryId: formData.countryId || undefined,
        gradeId: formData.gradeId || undefined,
        branchId: formData.branchId || undefined,
        chapterId: formData.chapterId || undefined,
        numberOfQuestions: formData.questionCount || 10,
        difficultyDistribution: genDifficulty,
        allowedTypes: allowedTypes.length > 0 ? allowedTypes : undefined,
        isMinisterial: sourceFilter === 'ministerial' ? true : sourceFilter === 'practice' ? false : undefined,
      });

      if (questions.length === 0) {
        setErrorMsg('لم يتم العثور على أسئلة منشورة مطابقة للفلاتر المحددة في بنك الأسئلة.');
        return;
      }

      const mapped: QuestionWithMarks[] = questions.map(q => ({
        ...q,
        customMarks: Number(q.defaultMarks || 10),
      }));
      setSelectedQuestions(mapped);
      syncTotalMarks(mapped);

      const variants = questionGeneratorService.generateVariants(mapped, formData.modelsCount || 1);
      setFormData(p => ({ ...p, variants, difficultyDistribution: genDifficulty }));
    } catch (error) {
      console.error(error);
      setErrorMsg('حدث خطأ أثناء توليد الأسئلة.');
    } finally {
      setIsGenerating(false);
    }
  };

  const openManualPicker = async () => {
    setShowManualPicker(true);
    if (bankQuestions.length === 0) {
      const all = await questionBankService.getQuestions({ status: 'published' });
      setBankQuestions(all);
    }
  };

  const toggleManualQuestion = (q: Question) => {
    const exists = selectedQuestions.some(sq => sq.id === q.id);
    const updated = exists
      ? selectedQuestions.filter(sq => sq.id !== q.id)
      : [...selectedQuestions, { ...q, customMarks: Number(q.defaultMarks || 10) }];
    setSelectedQuestions(updated);
    syncTotalMarks(updated);
  };

  const handleRegenerateVariants = () => {
    const variants: ExamVariant[] = questionGeneratorService.generateVariants(
      selectedQuestions,
      Number(formData.modelsCount || 1)
    );
    setFormData(p => ({ ...p, variants }));
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!formData.title?.trim()) {
      setErrorMsg('يرجى إدخال عنوان الامتحان');
      return;
    }
    if (selectedQuestions.length === 0) {
      setErrorMsg('يجب إضافة أسئلة للامتحان قبل الحفظ');
      return;
    }

    setIsSaving(true);
    try {
      const variants =
        formData.variants && formData.variants.length === (formData.modelsCount || 1)
          ? formData.variants
          : questionGeneratorService.generateVariants(selectedQuestions, Number(formData.modelsCount || 1));

      const totalMarks = selectedQuestions.reduce((s, q) => s + Number(q.customMarks || 0), 0);

      const payload: Omit<Exam, 'id' | 'createdAt' | 'updatedAt'> = {
        ...formData,
        title: formData.title.trim(),
        description: formData.description || '',
        instructions: formData.instructions || '',
        type: formData.type || 'comprehensive',
        difficulty: formData.difficulty || 'medium',
        questionCount: selectedQuestions.length,
        durationMinutes: Number(formData.durationMinutes || 45),
        totalMarks,
        passingScore: Number(formData.passingScore || 50),
        variants,
        showResultImmediately: formData.showResultTiming === 'immediate',
        randomizeQuestions: Boolean(formData.randomizeQuestions),
        randomizeOptions: Boolean(formData.randomizeOptions),
        showCorrectAnswers: Boolean(formData.showCorrectAnswers),
        allowRetake: Boolean(formData.allowRetake),
        maxAttempts: Number(formData.maxAttempts || 1),
        status: (formData.status as any) || 'draft',
      };

      if (isEdit && id) {
        await examService.updateExamWithQuestions(id, payload, selectedQuestions);
      } else {
        await examService.createExam(payload, selectedQuestions);
      }
      navigate('/admin/exams');
    } catch (error) {
      console.error(error);
      setErrorMsg('حدث خطأ أثناء حفظ الامتحان');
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

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-20">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate('/admin/exams')} className="p-2 bg-white rounded-full hover:bg-slate-100 border border-slate-200">
            <ArrowRight className="w-5 h-5 text-slate-600" />
          </button>
          <div>
            <h1 className="text-3xl font-bold font-cairo text-slate-900">
              {isEdit ? 'تعديل الامتحان' : 'محرك إنشاء الامتحانات'}
            </h1>
            <p className="text-sm text-slate-500">امتحانات إلكترونية وورقية متعددة النماذج مرتبطة ببنك الأسئلة والمنهج</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedQuestions.length > 0 && (
            <Button variant="outline" onClick={() => setShowPrintModal(true)} className="gap-2">
              <Printer className="w-4 h-4" /> معاينة الطباعة الورقية
            </Button>
          )}
          {step > 1 && <Button variant="outline" onClick={() => setStep(step - 1)}>السابق</Button>}
          {step < 3 && <Button onClick={() => setStep(step + 1)}>التالي</Button>}
          {step === 3 && (
            <Button onClick={handleSave} disabled={isSaving} className="gap-2 bg-success-600 hover:bg-success-700">
              {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
              حفظ واعتماد الامتحان
            </Button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">إغلاق</button>
        </div>
      )}

      {/* Stepper */}
      <div className="flex items-center justify-between mb-6 bg-white p-3 rounded-2xl border border-slate-200">
        {[
          { num: 1, title: '1. النطاق والمعلومات الأساسية' },
          { num: 2, title: '2. الأسئلة والدرجات' },
          { num: 3, title: '3. النماذج والجدولة والأمان' },
        ].map(s => (
          <button
            key={s.num}
            type="button"
            onClick={() => setStep(s.num)}
            className={`flex-1 py-2.5 px-3 rounded-xl text-sm font-bold transition-all ${
              step === s.num ? 'bg-primary-600 text-white shadow' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {s.title}
          </button>
        ))}
      </div>

      {step === 1 && (
        <Card>
          <CardHeader><CardTitle>بيانات ونطاق الامتحان</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Input label="عنوان الامتحان" name="title" value={formData.title} onChange={handleChange} placeholder="مثال: امتحان نصف السنة - الفصل الأول والثاني" />

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">الوصف والتنبيهات</label>
              <textarea name="description" value={formData.description} onChange={handleChange} className="w-full p-3 rounded-xl border border-slate-200 h-20" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">نمط التقديم</label>
                <select name="deliveryMode" value={formData.deliveryMode || 'electronic'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="electronic">إلكتروني تفاعلي</option>
                  <option value="paper">ورقي قابل للطباعة</option>
                  <option value="hybrid">هجين (إلكتروني + ورقي بخط اليد)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">نوع الاختبار</label>
                <select name="type" value={formData.type} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="practice">تدريب</option>
                  <option value="lesson_test">اختبار درس</option>
                  <option value="unit_test">اختبار وحدة</option>
                  <option value="chapter_test">اختبار فصل</option>
                  <option value="comprehensive">شامل</option>
                  <option value="ministerial_simulation">محاكاة وزاري</option>
                  <option value="diagnostic">تشخيصي</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">طريقة البناء</label>
                <select name="creationMode" value={formData.creationMode || 'auto'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="auto">توليد آلي حسب المعايير</option>
                  <option value="manual">اختيار يدوي من بنك الأسئلة</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الدولة</label>
                <select name="countryId" value={formData.countryId || 'iq'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  {countries.map(c => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الصف الدراسي</label>
                <select name="gradeId" value={formData.gradeId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">كل الصفوف</option>
                  {grades.map(g => <option key={g.id} value={g.id}>{g.nameAr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الفرع</label>
                <select name="branchId" value={formData.branchId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">عام / جميع الفروع</option>
                  {branches.map(b => <option key={b.id} value={b.id}>{b.nameAr}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">الفصل</label>
                <select name="chapterId" value={formData.chapterId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">كل الفصول (شامل)</option>
                  {chapters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </div>
            </div>

            {(formData.deliveryMode === 'paper' || formData.deliveryMode === 'hybrid') && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 mt-4">
                <h4 className="font-bold text-slate-800 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary-600" /> ترويسة النسخة الورقية الرسمية
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Input
                    label="الترويسة الوزارية"
                    value={formData.paperExamConfig?.ministryHeader || ''}
                    onChange={e => setFormData(p => ({ ...p, paperExamConfig: { ...p.paperExamConfig, ministryHeader: e.target.value } }))}
                  />
                  <Input
                    label="اسم المدرسة / المنصة"
                    value={formData.paperExamConfig?.schoolName || ''}
                    onChange={e => setFormData(p => ({ ...p, paperExamConfig: { ...p.paperExamConfig, schoolName: e.target.value } }))}
                  />
                  <Input
                    label="العام الدراسي"
                    value={formData.paperExamConfig?.academicYear || ''}
                    onChange={e => setFormData(p => ({ ...p, paperExamConfig: { ...p.paperExamConfig, academicYear: e.target.value } }))}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <div className="space-y-6">
          <Card className="bg-primary-50/70 border-primary-100">
            <CardContent className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-bold text-primary-900 flex items-center gap-2">
                  <Wand2 className="w-5 h-5" /> التوليد الآلي أو الانتقاء اليدوي من بنك الأسئلة
                </h3>
                <Button variant="outline" onClick={openManualPicker} className="gap-2 bg-white">
                  <Plus className="w-4 h-4" /> اختيار أسئلة يدوياً من البنك
                </Button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                <div>
                  <label className="text-xs text-slate-600 block mb-1">عدد الأسئلة</label>
                  <Input type="number" name="questionCount" value={String(formData.questionCount)} onChange={handleChange} />
                </div>
                <div>
                  <label className="text-xs text-slate-600 block mb-1">% سهل</label>
                  <Input type="number" value={String(genDifficulty.easy)} onChange={e => setGenDifficulty(p => ({ ...p, easy: Number(e.target.value) }))} />
                </div>
                <div>
                  <label className="text-xs text-slate-600 block mb-1">% متوسط</label>
                  <Input type="number" value={String(genDifficulty.medium)} onChange={e => setGenDifficulty(p => ({ ...p, medium: Number(e.target.value) }))} />
                </div>
                <div>
                  <label className="text-xs text-slate-600 block mb-1">% صعب</label>
                  <Input type="number" value={String(genDifficulty.hard)} onChange={e => setGenDifficulty(p => ({ ...p, hard: Number(e.target.value) }))} />
                </div>
                <div>
                  <label className="text-xs text-slate-600 block mb-1">% صعب جداً</label>
                  <Input type="number" value={String(genDifficulty.very_hard)} onChange={e => setGenDifficulty(p => ({ ...p, very_hard: Number(e.target.value) }))} />
                </div>
                <div>
                  <label className="text-xs text-slate-600 block mb-1">المصدر</label>
                  <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value as any)} className="w-full h-10 px-2 rounded-lg border border-slate-200 bg-white text-sm">
                    <option value="both">الكل (وزاري + تدريبي)</option>
                    <option value="ministerial">وزاري فقط</option>
                    <option value="practice">تدريبي فقط</option>
                  </select>
                </div>
              </div>

              <Button onClick={handleGenerate} disabled={isGenerating} className="w-full gap-2">
                {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                توليد أسئلة مطابقة للتوزيع
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>الأسئلة المختارة ({selectedQuestions.length}) — المجموع: {selectedQuestions.reduce((s, q) => s + q.customMarks, 0)} درجة</CardTitle>
            </CardHeader>
            <CardContent>
              {selectedQuestions.length === 0 ? (
                <div className="text-center py-10 text-slate-500">لم يتم اختيار أي أسئلة بعد. استخدم التوليد الآلي أو الانتقاء اليدوي أعلاه.</div>
              ) : (
                <div className="space-y-3">
                  {selectedQuestions.map((q, i) => (
                    <div key={q.id} className="p-4 rounded-xl border border-slate-200 flex items-center gap-4 bg-white">
                      <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-600 shrink-0">{i + 1}</div>
                      <div className="flex-1 min-w-0">
                        <p className="line-clamp-2 text-slate-800 text-sm font-medium">{q.questionText}</p>
                        <div className="flex flex-wrap gap-2 mt-1.5">
                          <span className="text-[11px] px-2 py-0.5 bg-slate-100 rounded text-slate-600">{q.questionType}</span>
                          <span className="text-[11px] px-2 py-0.5 bg-slate-100 rounded text-slate-600">{q.difficulty}</span>
                          {q.isMinisterial && <span className="text-[11px] px-2 py-0.5 bg-amber-100 text-amber-800 rounded">وزاري {q.sourceYear}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Input
                          type="number"
                          value={String(q.customMarks)}
                          onChange={e => {
                            const val = Math.max(1, Number(e.target.value));
                            const updated = selectedQuestions.map(item => (item.id === q.id ? { ...item, customMarks: val } : item));
                            setSelectedQuestions(updated);
                            syncTotalMarks(updated);
                          }}
                          className="w-20 h-9 text-center"
                        />
                        <span className="text-xs text-slate-500">درجة</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const updated = selectedQuestions.filter(sq => sq.id !== q.id);
                            setSelectedQuestions(updated);
                            syncTotalMarks(updated);
                          }}
                          className="text-danger-600 border-danger-200 hover:bg-danger-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {step === 3 && (
        <Card>
          <CardHeader><CardTitle>النماذج الامتحانية والجدولة والأمان</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Input label="المدة (دقيقة)" type="number" name="durationMinutes" value={String(formData.durationMinutes)} onChange={handleChange} />
              <Input label="الدرجة الكلية (محسوبة)" type="number" name="totalMarks" value={String(formData.totalMarks)} onChange={handleChange} />
              <Input label="درجة النجاح (%)" type="number" name="passingScore" value={String(formData.passingScore)} onChange={handleChange} />
              <Input label="عدد النماذج (A, B, C...)" type="number" name="modelsCount" value={String(formData.modelsCount || 1)} onChange={handleChange} />
            </div>

            {/* Variants Preview */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-slate-800 text-sm">نماذج الامتحان بترتيب مختلف للأسئلة ({formData.variants?.length || formData.modelsCount || 1} نموذج)</p>
                <p className="text-xs text-slate-500">يوزع النظام النماذج تلقائياً بين الطلبة للحد من الغش، ويمكن طباعة كل نموذج بشكل مستقل.</p>
              </div>
              <div className="flex items-center gap-2">
                {formData.variants?.map(v => (
                  <button
                    key={v.modelCode}
                    type="button"
                    onClick={() => {
                      setPreviewVariant(v.modelCode);
                      setShowPrintModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold hover:border-primary-500"
                  >
                    طباعة نموذج {v.modelCode}
                  </button>
                ))}
                <Button variant="outline" size="sm" onClick={handleRegenerateVariants} className="gap-1.5">
                  <Shuffle className="w-4 h-4" /> توليد النماذج الآن
                </Button>
              </div>
            </div>

            {/* Schedule */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">موعد فتح الامتحان (اختياري)</label>
                <input
                  type="datetime-local"
                  value={formData.startAt ? formData.startAt.slice(0, 16) : ''}
                  onChange={e => setFormData(p => ({ ...p, startAt: e.target.value ? new Date(e.target.value).toISOString() : undefined }))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">موعد إغلاق الامتحان (اختياري)</label>
                <input
                  type="datetime-local"
                  value={formData.endAt ? formData.endAt.slice(0, 16) : ''}
                  onChange={e => setFormData(p => ({ ...p, endAt: e.target.value ? new Date(e.target.value).toISOString() : undefined }))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200"
                />
              </div>
            </div>

            {/* Result Release & Retake */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">سياسة إظهار النتيجة للطالب</label>
                <select name="showResultTiming" value={formData.showResultTiming || 'immediate'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="immediate">مباشرة بعد تسليم الامتحان (للأسئلة الموضوعية)</option>
                  <option value="after_teacher_approval">بعد تصحيح الأستاذ واعتماد الدرجة النهائية</option>
                  <option value="after_close">بعد انتهاء موعد الامتحان لجميع الطلبة</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">حالة النشر</label>
                <select name="status" value={formData.status} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="draft">مسودة (مخفي عن الطلبة)</option>
                  <option value="published">منشور (متاح وفق الموعد)</option>
                  <option value="closed">مغلق</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" name="showCorrectAnswers" checked={!!formData.showCorrectAnswers} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-800">السماح بإظهار الإجابات الصحيحة والحل النموذجي بعد إظهار النتيجة</span>
              </label>
              <label className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" name="allowConnectionRecovery" checked={formData.allowConnectionRecovery !== false} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-800">تفعيل استعادة الامتحان التلقائية عند انقطاع الإنترنت والاتصال</span>
              </label>
              <label className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" name="allowRetake" checked={!!formData.allowRetake} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-800">السماح بإعادة الامتحان</span>
              </label>
              {formData.allowRetake && (
                <Input label="أقصى عدد للمحاولات" type="number" name="maxAttempts" value={String(formData.maxAttempts || 1)} onChange={handleChange} className="max-w-xs" />
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Manual Question Picker Modal */}
      {showManualPicker && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900">اختيار أسئلة من بنك الأسئلة</h3>
              <Button variant="ghost" size="sm" onClick={() => setShowManualPicker(false)}>إغلاق</Button>
            </div>
            <div className="p-4 border-b border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3.5" />
                <Input
                  value={bankSearch}
                  onChange={e => setBankSearch(e.target.value)}
                  placeholder="ابحث بنص السؤال أو الموضوع..."
                  className="pr-10"
                />
              </div>
            </div>
            <div className="p-4 overflow-y-auto space-y-2 flex-1">
              {bankQuestions
                .filter(q =>
                  !bankSearch.trim() ||
                  q.questionText.toLowerCase().includes(bankSearch.toLowerCase()) ||
                  (q.topic || '').toLowerCase().includes(bankSearch.toLowerCase())
                )
                .map(q => {
                  const picked = selectedQuestions.some(sq => sq.id === q.id);
                  return (
                    <div
                      key={q.id}
                      onClick={() => toggleManualQuestion(q)}
                      className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-3 transition-all ${
                        picked ? 'border-primary-500 bg-primary-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800 line-clamp-2">{q.questionText}</p>
                        <div className="flex gap-2 mt-1 text-xs text-slate-500">
                          <span>{q.questionType}</span>
                          <span>• {q.topic || 'عام'}</span>
                          <span>• {q.difficulty}</span>
                        </div>
                      </div>
                      {picked ? <CheckCircle2 className="w-5 h-5 text-primary-600 shrink-0" /> : <Plus className="w-5 h-5 text-slate-400 shrink-0" />}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {showPrintModal && (
        <PrintablePaperExam
          exam={formData}
          items={selectedQuestions.map(q => ({ question: q, marks: q.customMarks }))}
          selectedVariantCode={previewVariant}
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
}
