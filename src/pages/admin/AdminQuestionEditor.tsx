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
import { ArrowRight, Save, Loader2, Plus, Trash2, UploadCloud, Languages, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation, getLocalizedField } from '../../i18n';

const QUESTION_TYPES: Array<{ value: QuestionType; labelAr: string; labelEn: string }> = [
  { value: 'multiple_choice', labelAr: 'الاختيار من متعدد (MCQ)', labelEn: 'Multiple Choice (MCQ)' },
  { value: 'true_false', labelAr: 'صح وخطأ', labelEn: 'True / False' },
  { value: 'fill_blank', labelAr: 'أكمل الفراغ / إجابة قصيرة', labelEn: 'Fill in the Blank / Short Answer' },
  { value: 'numerical', labelAr: 'إجابة رقمية محددة', labelEn: 'Exact Numerical Answer' },
  { value: 'definition', labelAr: 'التعريفات والمصطلحات', labelEn: 'Definitions & Terms' },
  { value: 'essay', labelAr: 'الأسئلة المقالية', labelEn: 'Essay Question' },
  { value: 'math_problem', labelAr: 'مسألة رياضية (مع خطوات)', labelEn: 'Math Problem (Step-by-Step)' },
  { value: 'proof', labelAr: 'البرهان والتعليل', labelEn: 'Proof & Justification' },
  { value: 'matching', labelAr: 'المطابقة (وصل العمودين)', labelEn: 'Matching Pairs' },
  { value: 'ordering', labelAr: 'الترتيب التسلسلي', labelEn: 'Sequential Ordering' },
  { value: 'image_response', labelAr: 'إجابة مرفقة بالصور والرسوم', labelEn: 'Image / Diagram Response' },
  { value: 'handwritten', labelAr: 'حل ورقي بخط اليد (مركز التصحيح)', labelEn: 'Handwritten Solution (Paper Upload)' },
];

export function AdminQuestionEditor() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { language } = useTranslation();
  const isEn = language === 'en';

  const [isLoading, setIsLoading] = useState(isEdit);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [countries, setCountries] = useState<Country[]>([]);
  const [stages, setStages] = useState<EducationalStage[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  const [showEnglishFields, setShowEnglishFields] = useState(false);

  const [formData, setFormData] = useState<Partial<Question>>({
    questionText: '',
    questionTextEn: '',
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
    topicEn: '',
    defaultMarks: 10,
    options: ['', '', '', ''],
    optionsEn: ['', '', '', ''],
    matchingPairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    orderingItems: ['', '', ''],
    acceptedAnswers: [],
    rubricSteps: [{ stepTitle: isEn ? 'Step 1: Write the formula or givens' : 'الخطوة الأولى: كتابة القانون أو المعطيات', marks: 5 }],
    requiresPaperUpload: false,
    correctAnswer: '',
    solution: '',
    solutionEn: '',
    explanation: '',
    explanationEn: '',
    hints: [''],
    hintsEn: [''],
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
          const opts = q.options?.length ? q.options : ['', '', '', ''];
          const optsEn = opts.map((_, idx) => q.optionsEn?.[idx] || '');
          const hasEnglish = Boolean(
            q.questionTextEn?.trim() ||
            q.topicEn?.trim() ||
            q.solutionEn?.trim() ||
            q.explanationEn?.trim() ||
            q.optionsEn?.some(o => o?.trim()) ||
            q.hintsEn?.some(h => h?.trim())
          );
          if (hasEnglish) {
            setShowEnglishFields(true);
          }
          setFormData({
            ...q,
            questionTextEn: q.questionTextEn || '',
            topicEn: q.topicEn || '',
            solutionEn: q.solutionEn || '',
            explanationEn: q.explanationEn || '',
            options: opts,
            optionsEn: optsEn,
            matchingPairs: q.matchingPairs?.length ? q.matchingPairs : [{ left: '', right: '' }, { left: '', right: '' }],
            orderingItems: q.orderingItems?.length ? q.orderingItems : ['', '', ''],
            acceptedAnswers: q.acceptedAnswers || [],
            rubricSteps: q.rubricSteps?.length ? q.rubricSteps : [{ stepTitle: '', marks: 5 }],
            hints: q.hints?.length ? q.hints : [''],
            hintsEn: q.hintsEn?.length ? q.hintsEn : [''],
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

  const handleOptionEnChange = (index: number, value: string) => {
    const newOptionsEn = [...(formData.optionsEn || [])];
    while (newOptionsEn.length <= index) {
      newOptionsEn.push('');
    }
    newOptionsEn[index] = value;
    setFormData(prev => ({ ...prev, optionsEn: newOptionsEn }));
  };

  const handleHintEnChange = (index: number, value: string) => {
    const newHintsEn = [...(formData.hintsEn || [])];
    newHintsEn[index] = value;
    setFormData(prev => ({ ...prev, hintsEn: newHintsEn }));
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!formData.questionText?.trim()) {
      setErrorMsg(isEn ? 'Please enter the question text.' : 'يرجى إدخال نص السؤال');
      return;
    }

    setIsSaving(true);
    try {
      const qType = formData.questionType as QuestionType;
      const cleanMatching = (formData.matchingPairs || []).filter(p => p.left.trim() && p.right.trim());
      const cleanOrdering = (formData.orderingItems || []).filter(s => s.trim());
      const rawOptions = formData.options || [];
      const rawOptionsEn = formData.optionsEn || [];
      const cleanOptions: string[] = [];
      const cleanOptionsEn: string[] = [];
      rawOptions.forEach((opt, idx) => {
        if (opt.trim()) {
          cleanOptions.push(opt);
          cleanOptionsEn.push((rawOptionsEn[idx] || '').trim());
        }
      });
      const hasAnyOptionEn = cleanOptionsEn.some(Boolean);
      const cleanRubric = (formData.rubricSteps || []).filter(s => s.stepTitle.trim());
      const cleanHintsEn = (formData.hintsEn || []).map(h => h.trim()).filter(Boolean);
      const cleanQuestionTextEn = formData.questionTextEn?.trim() || undefined;
      const cleanTopicEn = formData.topicEn?.trim() || undefined;
      const cleanSolutionEn = formData.solutionEn?.trim() || undefined;
      const cleanExplanationEn = formData.explanationEn?.trim() || undefined;

      let computedCorrect: string | string[] = formData.correctAnswer || '';
      if (qType === 'ordering') {
        computedCorrect = cleanOrdering;
      } else if (qType === 'matching') {
        computedCorrect = cleanMatching.map(p => `${p.left}=>${p.right}`);
      }

      const payload: Omit<Question, 'id' | 'createdAt' | 'updatedAt'> = {
        questionText: formData.questionText.trim(),
        ...(cleanQuestionTextEn ? { questionTextEn: cleanQuestionTextEn } : {}),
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
        ...(cleanTopicEn ? { topicEn: cleanTopicEn } : {}),
        defaultMarks: Number(formData.defaultMarks || 10),
        options: qType === 'multiple_choice' ? cleanOptions : undefined,
        ...(qType === 'multiple_choice' && hasAnyOptionEn ? { optionsEn: cleanOptionsEn } : {}),
        matchingPairs: qType === 'matching' ? cleanMatching : undefined,
        orderingItems: qType === 'ordering' ? cleanOrdering : undefined,
        acceptedAnswers: (formData.acceptedAnswers || []).map(s => s.trim()).filter(Boolean),
        rubricSteps: cleanRubric.length > 0 ? cleanRubric : undefined,
        requiresPaperUpload: Boolean(formData.requiresPaperUpload),
        correctAnswer: computedCorrect,
        solution: formData.solution || '',
        ...(cleanSolutionEn ? { solutionEn: cleanSolutionEn } : {}),
        explanation: formData.explanation || '',
        ...(cleanExplanationEn ? { explanationEn: cleanExplanationEn } : {}),
        hints: (formData.hints || []).map(h => h.trim()).filter(Boolean),
        ...(cleanHintsEn.length > 0 ? { hintsEn: cleanHintsEn } : {}),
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
      setErrorMsg(
        isEn
          ? 'An error occurred while saving the question. Please try again.'
          : 'حدث خطأ أثناء حفظ السؤال. يرجى المحاولة مرة أخرى.'
      );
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
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/admin/questions')}
            className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors border border-slate-200"
            aria-label={isEn ? 'Back to Questions' : 'العودة إلى الأسئلة'}
          >
            <ArrowRight className="w-5 h-5 text-slate-600 ltr:rotate-180" />
          </button>
          <h1 className="text-3xl font-bold font-cairo text-slate-900">
            {isEdit
              ? isEn ? 'Edit Question' : 'تعديل السؤال'
              : isEn ? 'Add New Question' : 'إضافة سؤال جديد'}
          </h1>
        </div>
        <Button onClick={handleSave} disabled={isSaving} className="gap-2">
          {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          {isEn ? 'Save Question' : 'حفظ السؤال'}
        </Button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">
            {isEn ? 'Dismiss' : 'إغلاق'}
          </button>
        </div>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>{isEn ? 'Classification & Type' : 'التصنيف والنوع'}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Question Type' : 'نوع السؤال'}
                </label>
                <select name="questionType" value={qType} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none text-slate-700 bg-white">
                  {QUESTION_TYPES.map(qt => (
                    <option key={qt.value} value={qt.value}>{isEn ? qt.labelEn : qt.labelAr}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Difficulty Level' : 'مستوى الصعوبة'}
                </label>
                <select name="difficulty" value={formData.difficulty} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none text-slate-700 bg-white">
                  <option value="easy">{isEn ? 'Easy' : 'سهل'}</option>
                  <option value="medium">{isEn ? 'Medium' : 'متوسط'}</option>
                  <option value="hard">{isEn ? 'Hard' : 'صعب'}</option>
                  <option value="very_hard">{isEn ? 'Very Hard (Distinguished)' : 'صعب جداً (تميز)'}</option>
                </select>
              </div>
              <Input
                label={isEn ? 'Default Marks' : 'الدرجة الافتراضية'}
                type="number"
                name="defaultMarks"
                value={String(formData.defaultMarks || 10)}
                onChange={handleChange}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Country' : 'الدولة'}
                </label>
                <select name="countryId" value={formData.countryId || 'iq'} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  {countries.map(c => (
                    <option key={c.id} value={c.id}>{getLocalizedField(c.nameAr, c.nameEn, language)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Grade Level' : 'المرحلة / الصف'}
                </label>
                <select name="gradeId" value={formData.gradeId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">{isEn ? 'All Grades' : 'كل الصفوف'}</option>
                  {grades.map(g => (
                    <option key={g.id} value={g.id}>{getLocalizedField(g.nameAr, g.nameEn, language)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Academic Branch' : 'الفرع'}
                </label>
                <select name="branchId" value={formData.branchId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">{isEn ? 'General / All' : 'عام / الكل'}</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{getLocalizedField(b.nameAr, b.nameEn, language)}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Subject / Chapter' : 'المادة / الفصل'}
                </label>
                <select name="chapterId" value={formData.chapterId || ''} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="">{isEn ? 'Select chapter...' : 'اختر الفصل...'}</option>
                  {chapters.map(c => (
                    <option key={c.id} value={c.id}>{getLocalizedField(c.title, c.titleEn, language)}</option>
                  ))}
                </select>
              </div>
              <Input
                label={isEn ? 'Topic (Arabic)' : 'الموضوع'}
                name="topic"
                value={formData.topic || ''}
                onChange={handleChange}
                placeholder={isEn ? 'e.g. Definite Integration' : 'مثال: التكامل المحدد'}
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Status' : 'الحالة'}
                </label>
                <select name="status" value={formData.status} onChange={handleChange} className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white">
                  <option value="published">{isEn ? 'Published' : 'منشور'}</option>
                  <option value="draft">{isEn ? 'Draft' : 'مسودة'}</option>
                  <option value="archived">{isEn ? 'Archived' : 'مؤرشف'}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" name="isMinisterial" checked={!!formData.isMinisterial} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-700">
                  {isEn ? 'Official Ministerial Question' : 'سؤال وزاري رسمي'}
                </span>
              </label>

              {formData.isMinisterial && (
                <div className="flex items-center gap-3">
                  <Input name="sourceYear" type="number" value={String(formData.sourceYear || 2024)} onChange={handleChange} className="w-24 h-9" />
                  <select name="sourceRound" value={formData.sourceRound || 'first'} onChange={handleChange} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm">
                    <option value="first">{isEn ? 'First Round' : 'الدور الأول'}</option>
                    <option value="second">{isEn ? 'Second Round' : 'الدور الثاني'}</option>
                    <option value="third">{isEn ? 'Third Round' : 'الدور الثالث'}</option>
                    <option value="preliminary">{isEn ? 'Preliminary' : 'التمهيدي'}</option>
                    <option value="supplementary">{isEn ? 'Supplementary' : 'التكميلي'}</option>
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer ms-auto">
                <input type="checkbox" name="requiresPaperUpload" checked={!!formData.requiresPaperUpload} onChange={handleChange} className="w-4 h-4 text-primary-600 rounded" />
                <span className="font-medium text-slate-700 flex items-center gap-1">
                  <UploadCloud className="w-4 h-4 text-primary-600" />
                  {isEn ? 'Requires Handwritten Solution / Image' : 'يتطلب رفع ورقة حل / صورة'}
                </span>
              </label>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {isEn ? (
                  <>Question Text (supports Markdown & KaTeX such as <span dir="ltr" className="inline-block font-mono text-xs">$x^2$</span>)</>
                ) : (
                  <>نص السؤال (يدعم Markdown ومعادلات KaTeX مثل <span dir="ltr" className="inline-block font-mono text-xs">$x^2$</span>)</>
                )}
              </label>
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
              <CardTitle>{isEn ? 'Multiple Choice Options' : 'خيارات الاختيار من متعدد'}</CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setFormData(p => ({
                    ...p,
                    options: [...(p.options || []), ''],
                    optionsEn: [...(p.optionsEn || []), ''],
                  }))
                }
              >
                <Plus className="w-4 h-4 me-1" /> {isEn ? 'Add Option' : 'إضافة خيار'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.options?.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-600 shrink-0">{idx + 1}</div>
                  <Input
                    value={opt}
                    onChange={e => handleOptionChange(idx, e.target.value)}
                    className="flex-1"
                    placeholder={isEn ? `Option ${idx + 1} (Arabic)` : `الخيار ${idx + 1}`}
                  />
                  <label className="flex items-center gap-2 shrink-0 cursor-pointer">
                    <input
                      type="radio"
                      name="correctAnswerMcq"
                      checked={formData.correctAnswer === opt && opt !== ''}
                      onChange={() => setFormData(prev => ({ ...prev, correctAnswer: opt }))}
                      className="w-4 h-4 text-success-600"
                    />
                    <span className="text-sm text-slate-700 font-medium">{isEn ? 'Correct' : 'صحيح'}</span>
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {qType === 'true_false' && (
          <Card>
            <CardHeader><CardTitle>{isEn ? 'Correct Answer (True / False)' : 'الإجابة الصحيحة (صح / خطأ)'}</CardTitle></CardHeader>
            <CardContent className="flex gap-4">
              {[
                { value: 'صح', label: isEn ? 'True' : 'صح' },
                { value: 'خطأ', label: isEn ? 'False' : 'خطأ' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFormData(p => ({ ...p, correctAnswer: opt.value }))}
                  className={`flex-1 py-3 rounded-xl border-2 font-bold transition-all ${
                    formData.correctAnswer === opt.value
                      ? 'border-success-500 bg-success-50 text-success-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </CardContent>
          </Card>
        )}

        {(qType === 'numerical' || qType === 'fill_blank') && (
          <Card>
            <CardHeader><CardTitle>{isEn ? 'Canonical Answer & Accepted Variants' : 'الإجابة المعتمدة والبدائل المقبولة'}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Input
                label={isEn ? 'Primary Correct Answer' : 'الإجابة الصحيحة الأساسية'}
                name="correctAnswer"
                value={String(formData.correctAnswer || '')}
                onChange={handleChange}
              />
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {isEn ? 'Accepted alternative forms (separate with `,`)' : 'صيغ بديلة مقبولة (افصل بينها بفاصلة `،` أو `,`)'}
                </label>
                <Input
                  value={(formData.acceptedAnswers || []).join(', ')}
                  onChange={e => setFormData(p => ({ ...p, acceptedAnswers: e.target.value.split(/[,،]/).map(s => s.trim()) }))}
                  placeholder={isEn ? 'e.g. 12, 12.0, twelve' : 'مثال: 12, 12.0, اثنا عشر'}
                />
              </div>
            </CardContent>
          </Card>
        )}

        {qType === 'matching' && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>{isEn ? 'Matching Pairs (Column A ↔ Column B)' : 'أزواج المطابقة (العمود أ ↔ العمود ب)'}</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, matchingPairs: [...(p.matchingPairs || []), { left: '', right: '' }] }))}>
                <Plus className="w-4 h-4 me-1" /> {isEn ? 'Add Pair' : 'إضافة زوج'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.matchingPairs?.map((pair, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <Input
                    placeholder={isEn ? `Item ${idx + 1} (Column A)` : `العنصر ${idx + 1} (العمود أ)`}
                    value={pair.left}
                    onChange={e => handleMatchingChange(idx, 'left', e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Input
                      placeholder={isEn ? `Correct match ${idx + 1} (Column B)` : `المطابق الصحيح ${idx + 1} (العمود ب)`}
                      value={pair.right}
                      onChange={e => handleMatchingChange(idx, 'right', e.target.value)}
                      className="flex-1"
                    />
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
              <CardTitle>{isEn ? 'Correct Ordering Steps (First to Last)' : 'عناصر الترتيب الصحيح (من الأول إلى الأخير)'}</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, orderingItems: [...(p.orderingItems || []), ''] }))}>
                <Plus className="w-4 h-4 me-1" /> {isEn ? 'Add Step' : 'إضافة خطوة'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.orderingItems?.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-full bg-primary-50 text-primary-700 font-bold flex items-center justify-center shrink-0">{idx + 1}</span>
                  <Input
                    value={item}
                    onChange={e => handleOrderingChange(idx, e.target.value)}
                    className="flex-1"
                    placeholder={isEn ? `Step #${idx + 1}` : `الخطوة رقم ${idx + 1}`}
                  />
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
              <CardTitle>{isEn ? 'Mark Distribution & Rubric Steps' : 'توزيع الدرجات والخطوات النموذجية (Rubric)'}</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, rubricSteps: [...(p.rubricSteps || []), { stepTitle: '', marks: 2 }] }))}>
                <Plus className="w-4 h-4 me-1" /> {isEn ? 'Add Rubric Step' : 'إضافة خطوة معيارية'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {formData.rubricSteps?.map((step, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <Input
                    value={step.stepTitle}
                    onChange={e => handleRubricChange(idx, 'stepTitle', e.target.value)}
                    className="flex-1"
                    placeholder={isEn ? 'Describe the required step' : 'وصف الخطوة المطلوبة من الطالب'}
                  />
                  <Input type="number" value={String(step.marks)} onChange={e => handleRubricChange(idx, 'marks', e.target.value)} className="w-24" />
                  <span className="text-xs text-slate-500">{isEn ? 'pts' : 'درجة'}</span>
                  <Button variant="outline" size="sm" onClick={() => setFormData(p => ({ ...p, rubricSteps: p.rubricSteps?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>{isEn ? 'Model Solution, Explanation & Hints' : 'الحل النموذجي والتفسير والتلميحات'}</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {isEn ? 'Detailed Model Solution (Markdown + LaTeX)' : 'الحل التفصيلي النموذجي (Markdown + LaTeX)'}
              </label>
              <textarea
                name="solution"
                value={formData.solution}
                onChange={handleChange}
                className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[140px]"
                dir="auto"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {isEn ? 'Scientific Reasoning / Pedagogical Note' : 'التعليل العلمي / التوضيح التربوي'}
              </label>
              <textarea
                name="explanation"
                value={formData.explanation || ''}
                onChange={handleChange}
                className="w-full p-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none h-20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                {isEn ? 'Student Hints' : 'تلميحات للطالب'}
              </label>
              <div className="space-y-2">
                {formData.hints?.map((hint, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input
                      value={hint}
                      onChange={e => handleHintChange(idx, e.target.value)}
                      className="flex-1"
                      placeholder={isEn ? 'Add a hint...' : 'أضف تلميحاً...'}
                    />
                    <Button variant="outline" onClick={() => setFormData(p => ({ ...p, hints: p.hints?.filter((_, i) => i !== idx) }))} className="text-danger-600">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" onClick={() => setFormData(p => ({ ...p, hints: [...(p.hints || []), ''] }))} className="gap-2 text-sm">
                  <Plus className="w-4 h-4" /> {isEn ? 'Add Hint' : 'إضافة تلميح'}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <button
            type="button"
            onClick={() => setShowEnglishFields(prev => !prev)}
            className="w-full flex items-center justify-between p-6 text-start hover:bg-slate-50/70 transition-colors rounded-xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center shrink-0">
                <Languages className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? 'English Translation (Optional)' : 'النسخة الإنجليزية (اختياري)'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Leave blank to automatically fall back to the Arabic content.'
                    : 'اترك الحقول فارغة للاعتماد التلقائي على المحتوى العربي.'}
                </p>
              </div>
            </div>
            {showEnglishFields ? (
              <ChevronUp className="w-5 h-5 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-5 h-5 text-slate-500 shrink-0" />
            )}
          </button>

          {showEnglishFields && (
            <CardContent className="space-y-5 border-t border-slate-100 pt-6" dir="ltr">
              <Input
                label="Topic (English)"
                name="topicEn"
                value={formData.topicEn || ''}
                onChange={handleChange}
                placeholder="e.g. Definite Integration"
              />

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Question Text (English — Markdown & KaTeX supported)
                </label>
                <textarea
                  name="questionTextEn"
                  value={formData.questionTextEn || ''}
                  onChange={handleChange}
                  dir="ltr"
                  className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[120px]"
                  placeholder="Enter the English version of the question..."
                />
              </div>

              {qType === 'multiple_choice' && (
                <div className="space-y-2.5">
                  <label className="block text-sm font-medium text-slate-700">
                    Multiple Choice Options (English — aligned by index)
                  </label>
                  {(formData.options || []).map((arOpt, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-600 shrink-0 text-sm">
                        {idx + 1}
                      </div>
                      <Input
                        value={formData.optionsEn?.[idx] || ''}
                        onChange={e => handleOptionEnChange(idx, e.target.value)}
                        className="flex-1"
                        dir="ltr"
                        placeholder={arOpt ? `English for "${arOpt}"` : `Option ${idx + 1} (English)`}
                      />
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Model Solution (English — Markdown + LaTeX)
                </label>
                <textarea
                  name="solutionEn"
                  value={formData.solutionEn || ''}
                  onChange={handleChange}
                  dir="ltr"
                  className="w-full p-4 rounded-xl border border-slate-200 focus:border-primary-500 outline-none min-h-[120px]"
                  placeholder="Enter the step-by-step English solution..."
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Explanation / Pedagogical Note (English)
                </label>
                <textarea
                  name="explanationEn"
                  value={formData.explanationEn || ''}
                  onChange={handleChange}
                  dir="ltr"
                  className="w-full p-3 rounded-xl border border-slate-200 focus:border-primary-500 outline-none h-20"
                  placeholder="Optional English explanation or key takeaway..."
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Student Hints (English)
                </label>
                <div className="space-y-2">
                  {(formData.hintsEn || []).map((hintEn, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={hintEn}
                        onChange={e => handleHintEnChange(idx, e.target.value)}
                        className="flex-1"
                        dir="ltr"
                        placeholder={`Hint ${idx + 1} (English)...`}
                      />
                      <Button
                        variant="outline"
                        onClick={() =>
                          setFormData(p => ({
                            ...p,
                            hintsEn: p.hintsEn?.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-danger-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    onClick={() => setFormData(p => ({ ...p, hintsEn: [...(p.hintsEn || []), ''] }))}
                    className="gap-2 text-sm"
                  >
                    <Plus className="w-4 h-4" /> Add English Hint
                  </Button>
                </div>
              </div>
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}
