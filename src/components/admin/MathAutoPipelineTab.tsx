import React, { useEffect, useMemo, useRef, useState } from 'react';
import { aiLearningService } from '../../services/aiLearningService';
import { curriculumService } from '../../services/curriculumService';
import { textbookService } from '../../services/textbookService';
import { questionBankService } from '../../services/questionBankService';
import { preparePdfForAiExtraction } from '../../lib/pdfExtractionHelper';
import {
  Chapter,
  Unit,
  Lesson,
  Textbook,
  TextbookPage,
  LessonStructuredContent,
  AiGeneratedQuestion,
} from '../../types';
import {
  Sparkles,
  BookOpen,
  FileText,
  Upload,
  HardDrive,
  Loader2,
  CheckCircle,
  AlertTriangle,
  ShieldCheck,
  Save,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Layers,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';
import { Input } from '../ui/Input';
import { MathMarkdown } from '../ui/MathMarkdown';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';
import { AutonomousCurriculumStudio } from './AutonomousCurriculumStudio';

interface GeneratedPackageResult {
  suggestedLessonTitle: string;
  lessonDescription: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  textbookExcerpt: string;
  structuredContent: LessonStructuredContent;
  practiceQuestions: Array<AiGeneratedQuestion & { included: boolean }>;
}

export function MathAutoPipelineTab() {
  const [pipelineMode, setPipelineMode] = useState<'autonomous' | 'single'>('autonomous');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [unitLessons, setUnitLessons] = useState<Lesson[]>([]);
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);
  const [bookPages, setBookPages] = useState<TextbookPage[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);

  // Target hierarchy
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [targetLessonMode, setTargetLessonMode] = useState<'create_new' | 'update_existing'>('create_new');
  const [selectedExistingLessonId, setSelectedExistingLessonId] = useState('');
  const [lessonTitleInput, setLessonTitleInput] = useState('');
  const [practiceCount, setPracticeCount] = useState(4);

  // Source Selection: indexed textbook pages OR uploaded/Drive PDF
  const [sourceMode, setSourceMode] = useState<'pdf_upload' | 'indexed_pages'>('pdf_upload');
  const [selectedTextbookId, setSelectedTextbookId] = useState('');
  const [filterPageStart, setFilterPageStart] = useState(1);
  const [filterPageEnd, setFilterPageEnd] = useState(8);

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfStartPage, setPdfStartPage] = useState(1);
  const [pdfEndPage, setPdfEndPage] = useState(6);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  // Pipeline state
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [generatedPkg, setGeneratedPkg] = useState<GeneratedPackageResult | null>(null);
  const [activePreviewLevel, setActivePreviewLevel] = useState<'quick' | 'simplified' | 'detailed' | 'advanced'>('detailed');
  const [expandedQuestionIdx, setExpandedQuestionIdx] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    async function init() {
      setIsInitialLoading(true);
      try {
        const [chs, tbs] = await Promise.all([
          curriculumService.getChapters(true),
          textbookService.getTextbooks({ includeUnpublished: true }),
        ]);
        setChapters(chs);
        setTextbooks(tbs);
        if (chs.length > 0) setSelectedChapterId(chs[0].id);
        if (tbs.length > 0) setSelectedTextbookId(tbs[0].id);
      } catch (err) {
        console.error('Error initializing math auto pipeline:', err);
      } finally {
        setIsInitialLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!selectedChapterId) {
      setUnits([]);
      setSelectedUnitId('');
      return;
    }
    curriculumService
      .getUnits(selectedChapterId, true)
      .then((list) => {
        setUnits(list);
        setSelectedUnitId(list[0]?.id || '');
      })
      .catch(() => setUnits([]));
  }, [selectedChapterId]);

  useEffect(() => {
    if (!selectedUnitId) {
      setUnitLessons([]);
      setSelectedExistingLessonId('');
      return;
    }
    curriculumService
      .getLessons(selectedUnitId, true)
      .then((list) => {
        setUnitLessons(list);
        if (list.length > 0) setSelectedExistingLessonId(list[0].id);
        else setSelectedExistingLessonId('');
      })
      .catch(() => setUnitLessons([]));
  }, [selectedUnitId]);

  useEffect(() => {
    if (!selectedTextbookId) {
      setBookPages([]);
      return;
    }
    textbookService
      .getTextbookPages(selectedTextbookId, { includeUnpublished: true })
      .then((pgs) => {
        setBookPages(pgs);
        if (pgs.length > 0) {
          const firstNum = Number(pgs[0].printedPageNumber || pgs[0].pageNumber || 1);
          setFilterPageStart(firstNum);
          setFilterPageEnd(firstNum + 5);
        }
      })
      .catch(() => setBookPages([]));
  }, [selectedTextbookId]);

  const matchingIndexedPages = useMemo(() => {
    return bookPages.filter((p) => {
      const pNum = Number(p.printedPageNumber || p.pageNumber || 1);
      const inChapter = !selectedChapterId || !p.chapterId || p.chapterId === selectedChapterId;
      return inChapter && pNum >= filterPageStart && pNum <= filterPageEnd && Boolean(p.extractedText?.trim());
    });
  }, [bookPages, selectedChapterId, filterPageStart, filterPageEnd]);

  const handleGeneratePackage = async () => {
    setFeedback(null);
    if (sourceMode === 'pdf_upload' && !pdfFile) {
      setFeedback({ type: 'error', text: 'يرجى رفع ملف PDF للكتاب الدراسي أو استيراده من Google Drive أولاً.' });
      return;
    }
    if (sourceMode === 'indexed_pages' && matchingIndexedPages.length === 0) {
      setFeedback({
        type: 'error',
        text: 'لا توجد صفحات مفهرسة تحتوي على نص في هذا النطاق. عدّل نطاق الصفحات أو اختر رفع PDF مباشرة.',
      });
      return;
    }

    setIsGenerating(true);
    try {
      const chapterObj = chapters.find((c) => c.id === selectedChapterId);
      const unitObj = units.find((u) => u.id === selectedUnitId);
      const existingLsn = unitLessons.find((l) => l.id === selectedExistingLessonId);
      const resolvedLessonTitle =
        lessonTitleInput.trim() ||
        (targetLessonMode === 'update_existing' ? existingLsn?.title : '') ||
        undefined;

      const preparedPdf =
        sourceMode === 'pdf_upload' && pdfFile
          ? await preparePdfForAiExtraction(pdfFile, {
              startPage: Math.max(1, Number(pdfStartPage) || 1),
              endPage: Math.max(pdfStartPage, Number(pdfEndPage) || pdfStartPage + 5),
              maxPages: 12,
              maxRenderedImages: 8,
              alwaysRenderMathImages: true,
            })
          : undefined;

      const res = await aiLearningService.generateLessonPackageFromPdf({
        lessonTitle: resolvedLessonTitle,
        chapterTitle: chapterObj?.title,
        unitTitle: unitObj?.title,
        subjectName: 'الرياضيات',
        gradeLabel: 'السادس الإعدادي العلمي',
        pdfFile: preparedPdf,
        textbookPages:
          sourceMode === 'indexed_pages'
            ? matchingIndexedPages.slice(0, 14).map((p) => ({
                pageNumber: p.pageNumber,
                printedPageNumber: p.printedPageNumber,
                title: p.title,
                extractedText: p.extractedText,
              }))
            : undefined,
        generatePracticeQuestionsCount: practiceCount,
      });

      setGeneratedPkg({
        ...res,
        practiceQuestions: (res.practiceQuestions || []).map((q) => ({ ...q, included: true })),
      });
      if (!lessonTitleInput.trim()) {
        setLessonTitleInput(res.suggestedLessonTitle);
      }
      setExpandedQuestionIdx({ 0: true });
      setFeedback({
        type: 'success',
        text: `اكتمل بناء الدرس الشامل بمعادلات KaTeX مع ${res.practiceQuestions?.length || 0} أسئلة تدريبية متدرجة! راجع المعاينة أدناه ثم احفظ أو انشر.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر توليد حزمة الدرس التلقائية.' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSavePackage = async (publishNow: boolean) => {
    if (!generatedPkg) return;
    if (!selectedChapterId || !selectedUnitId) {
      setFeedback({ type: 'error', text: 'يرجى تحديد الفصل والوحدة في المنهج لحفظ الدرس.' });
      return;
    }

    const finalTitle = lessonTitleInput.trim() || generatedPkg.suggestedLessonTitle;
    if (!finalTitle) {
      setFeedback({ type: 'error', text: 'يرجى إدخال عنوان للدرس قبل الحفظ.' });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    const targetStatus = publishNow ? 'published' : 'draft';

    try {
      let savedLessonId = '';
      const lessonPayload = {
        title: finalTitle,
        slug: finalTitle.toLowerCase().replace(/\s+/g, '-'),
        chapterId: selectedChapterId,
        unitId: selectedUnitId,
        description: generatedPkg.lessonDescription || generatedPkg.structuredContent.coreConcept.slice(0, 180),
        content: generatedPkg.structuredContent.detailedExplanation,
        textbookId: sourceMode === 'indexed_pages' ? selectedTextbookId || undefined : undefined,
        textbookExcerpt: generatedPkg.textbookExcerpt,
        textbookPageStart: generatedPkg.printedPageStart || (sourceMode === 'indexed_pages' ? filterPageStart : pdfStartPage),
        textbookPageEnd: generatedPkg.printedPageEnd || (sourceMode === 'indexed_pages' ? filterPageEnd : pdfEndPage),
        learningObjectives: generatedPkg.structuredContent.beforeYouStart?.whatYouWillLearn || [],
        structuredContent: generatedPkg.structuredContent,
        duration: 30,
        order: targetLessonMode === 'update_existing' ? undefined : unitLessons.length + 1,
        status: targetStatus as 'draft' | 'published',
      };

      if (targetLessonMode === 'update_existing' && selectedExistingLessonId) {
        const cleanUpdates = Object.fromEntries(
          Object.entries(lessonPayload).filter(([, v]) => v !== undefined)
        );
        await curriculumService.updateLesson(selectedExistingLessonId, cleanUpdates);
        savedLessonId = selectedExistingLessonId;
      } else {
        const docRef = await curriculumService.addLesson({
          ...lessonPayload,
          order: unitLessons.length + 1,
        });
        savedLessonId = docRef.id;
      }

      // Save selected generated practice questions linked cleanly to chapterId + lessonId
      const questionsToSave = generatedPkg.practiceQuestions.filter((q) => q.included);
      let savedQuestionsCount = 0;

      for (const q of questionsToSave) {
        await questionBankService.addQuestion({
          chapterId: selectedChapterId,
          unitId: selectedUnitId,
          lessonId: savedLessonId,
          topic: q.topic || finalTitle,
          questionType: (['multiple_choice', 'numerical', 'essay'].includes(q.questionType)
            ? q.questionType
            : 'multiple_choice') as any,
          difficulty: (['easy', 'medium', 'hard', 'very_hard'].includes(q.difficulty)
            ? q.difficulty
            : 'medium') as any,
          questionText: q.questionText,
          options: q.options || [],
          correctAnswer: q.correctAnswer,
          solution: q.solution,
          explanation: q.explanation || q.mistakeTrap || '',
          hints: q.hints || [],
          tags: [finalTitle, 'تدريب ذكي', 'رياضيات'],
          source: 'توليد منهجي ذكي من الكتاب',
          isMinisterial: false,
          status: targetStatus as 'draft' | 'published',
        });
        savedQuestionsCount++;
      }

      const refreshedLessons = await curriculumService.getLessons(selectedUnitId, true);
      setUnitLessons(refreshedLessons);

      setFeedback({
        type: 'success',
        text: publishNow
          ? `تم نشر الدرس "${finalTitle}" بكامل مستويات الشرح والقوانين والأمثلة + ${savedQuestionsCount} أسئلة تدريبية للطلاب مباشرة!`
          : `تم حفظ الدرس "${finalTitle}" + ${savedQuestionsCount} أسئلة تدريبية كمسودة للمراجعة.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر حفظ حزمة الدرس والأسئلة.' });
    } finally {
      setIsSaving(false);
    }
  };

  if (isInitialLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-800 px-1">
          <Layers className="w-4 h-4 text-primary-600" />
          <span>وضع المصنع الذكي:</span>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 gap-1">
          <button
            type="button"
            onClick={() => setPipelineMode('autonomous')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer',
              pipelineMode === 'autonomous'
                ? 'bg-primary-600 text-white'
                : 'text-slate-600 hover:bg-white'
            )}
          >
            المصنع الذكي المستقل (متعدد الدروس + الوزاريات)
          </button>
          <button
            type="button"
            onClick={() => setPipelineMode('single')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer',
              pipelineMode === 'single'
                ? 'bg-primary-600 text-white'
                : 'text-slate-600 hover:bg-white'
            )}
          >
            بناء درس مفرد سريع
          </button>
        </div>
      </div>

      {pipelineMode === 'autonomous' ? (
        <AutonomousCurriculumStudio />
      ) : (
        <div className="space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-primary-900 to-slate-900 text-white p-6 rounded-2xl shadow-lg space-y-2">
        <div className="inline-flex items-center gap-1.5 bg-white/15 px-3 py-1 rounded-full text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          المسار الآلي الكامل لمادة الرياضيات (PDF / الكتاب المنهجي ← درس مفصل + معادلات KaTeX + تمارين)
        </div>
        <h2 className="text-xl sm:text-2xl font-black font-cairo">
          بناء وتنظيم الدرس الكامل وتمارينه تلقائياً من صفحات الكتاب
        </h2>
        <p className="text-slate-200 text-xs sm:text-sm max-w-3xl leading-relaxed">
          ارفع ملف PDF لجزء/فصل من كتاب الرياضيات (أو اختر صفحات مفهرسة مسبقاً)، ليتولى الذكاء الاصطناعي استخلاص المفاهيم والمعادلات متعددة المتغيرات وصياغة الشرح بـ 4 مستويات مع أمثلة محلولة بالتعليل وتمارين تدريبية مرتبطة مباشرة بالمنهج.
        </p>
      </div>

      {feedback && (
        <div
          className={cn(
            'p-4 rounded-xl border text-sm font-bold flex items-center justify-between gap-3',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline shrink-0">
            إغلاق
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Controls */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-primary-600" />
                  1. مصدر صفحات الكتاب المنهجي
                </h3>
                <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSourceMode('pdf_upload')}
                    className={cn(
                      'px-2.5 py-1 rounded-md transition-all',
                      sourceMode === 'pdf_upload' ? 'bg-white text-primary-700 shadow-2xs' : 'text-slate-600'
                    )}
                  >
                    ملف PDF / Drive
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('indexed_pages')}
                    className={cn(
                      'px-2.5 py-1 rounded-md transition-all',
                      sourceMode === 'indexed_pages' ? 'bg-white text-primary-700 shadow-2xs' : 'text-slate-600'
                    )}
                  >
                    صفحات مفهرسة
                  </button>
                </div>
              </div>

              {sourceMode === 'pdf_upload' ? (
                <div className="space-y-3">
                  <div className="border-2 border-dashed border-primary-200 bg-primary-50/20 rounded-xl p-4 space-y-3">
                    {pdfFile ? (
                      <div className="p-2.5 bg-white border border-primary-200 rounded-lg text-xs font-bold text-primary-900 truncate">
                        ✓ {pdfFile.name} ({Math.max(1, Math.round(pdfFile.size / 1024))} KB)
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600">
                        اختر ملف PDF من جهازك أو مباشرة من Google Drive، ثم حدد نطاق الصفحات الخاصة بهذا الدرس.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => pdfInputRef.current?.click()}
                        className="text-xs gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" /> اختيار PDF من الجهاز
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDrivePickerOpen(true)}
                        className="text-xs gap-1.5 border-primary-300 text-primary-800"
                      >
                        <HardDrive className="w-3.5 h-3.5" /> من Google Drive
                      </Button>
                      <input
                        type="file"
                        ref={pdfInputRef}
                        accept=".pdf,application/pdf"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          setPdfFile(f);
                        }}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">من صفحة PDF:</label>
                      <Input
                        type="number"
                        min={1}
                        value={pdfStartPage}
                        onChange={(e) => setPdfStartPage(Math.max(1, Number(e.target.value) || 1))}
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">إلى صفحة PDF:</label>
                      <Input
                        type="number"
                        min={pdfStartPage}
                        value={pdfEndPage}
                        onChange={(e) => setPdfEndPage(Math.max(pdfStartPage, Number(e.target.value) || pdfStartPage))}
                        className="text-xs"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">الكتاب المسجل في المنصة:</label>
                    <select
                      value={selectedTextbookId}
                      onChange={(e) => setSelectedTextbookId(e.target.value)}
                      className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {textbooks.map((tb) => (
                        <option key={tb.id} value={tb.id}>
                          {tb.title} ({tb.edition || 'الطبعة الحالية'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">من صفحة مطبوعة:</label>
                      <Input
                        type="number"
                        min={1}
                        value={filterPageStart}
                        onChange={(e) => setFilterPageStart(Math.max(1, Number(e.target.value) || 1))}
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">إلى صفحة مطبوعة:</label>
                      <Input
                        type="number"
                        min={filterPageStart}
                        value={filterPageEnd}
                        onChange={(e) => setFilterPageEnd(Math.max(filterPageStart, Number(e.target.value) || filterPageStart))}
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    الصفحات المفهرسة المطابقة في هذا النطاق:{' '}
                    <strong className="text-primary-700">{matchingIndexedPages.length} صفحة</strong>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 pt-4 space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  2. الموضع المستهدف في المنهج
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">الفصل:</label>
                    <select
                      value={selectedChapterId}
                      onChange={(e) => setSelectedChapterId(e.target.value)}
                      className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {chapters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">الوحدة:</label>
                    <select
                      value={selectedUnitId}
                      onChange={(e) => setSelectedUnitId(e.target.value)}
                      className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                    >
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setTargetLessonMode('create_new')}
                    className={cn(
                      'flex-1 py-2 px-3 rounded-lg border font-bold transition-all',
                      targetLessonMode === 'create_new'
                        ? 'border-primary-600 bg-primary-50 text-primary-900'
                        : 'border-slate-200 text-slate-600'
                    )}
                  >
                    إنشاء درس جديد
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetLessonMode('update_existing')}
                    className={cn(
                      'flex-1 py-2 px-3 rounded-lg border font-bold transition-all',
                      targetLessonMode === 'update_existing'
                        ? 'border-primary-600 bg-primary-50 text-primary-900'
                        : 'border-slate-200 text-slate-600'
                    )}
                  >
                    تحديث درس موجود
                  </button>
                </div>

                {targetLessonMode === 'update_existing' && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">اختر الدرس لتحديث محتواه:</label>
                    <select
                      value={selectedExistingLessonId}
                      onChange={(e) => {
                        const lid = e.target.value;
                        setSelectedExistingLessonId(lid);
                        const match = unitLessons.find((l) => l.id === lid);
                        if (match) setLessonTitleInput(match.title);
                      }}
                      className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">اختر درساً...</option>
                      {unitLessons.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">
                    عنوان الدرس (اتركه فارغاً ليُستنتج تلقائياً من PDF):
                  </label>
                  <Input
                    value={lessonTitleInput}
                    onChange={(e) => setLessonTitleInput(e.target.value)}
                    placeholder="يُستخرج تلقائياً من عنوان موضوع الكتاب إن تُرك فارغاً"
                    className="text-xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">
                    عدد التمارين التدريبية المرافقة للدرس:
                  </label>
                  <Input
                    type="number"
                    min={2}
                    max={8}
                    value={practiceCount}
                    onChange={(e) => setPracticeCount(Math.min(8, Math.max(2, Number(e.target.value) || 4)))}
                    className="text-xs"
                  />
                </div>
              </div>

              <Button
                type="button"
                onClick={handleGeneratePackage}
                disabled={isGenerating}
                className="w-full gap-2 text-xs py-2.5 bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-700 hover:to-indigo-700"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    جاري استخلاص المعادلات وبناء الدرس والتمارين...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    بناء الدرس الشامل + التمارين بالذكاء الاصطناعي
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right Live Math Preview & Publish */}
        <div className="lg:col-span-7 space-y-4">
          {generatedPkg ? (
            <div className="space-y-4">
              {/* Save / Publish Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">حزمة الدرس جاهزة للاعتماد</span>
                  <span className="text-[11px] text-slate-500">
                    {generatedPkg.structuredContent.formulas?.length || 0} قوانين • مثال محلول • 4 مستويات شرح •{' '}
                    {generatedPkg.practiceQuestions.filter((q) => q.included).length} أسئلة تدريبية محددة
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleSavePackage(false)}
                    disabled={isSaving}
                    className="text-xs gap-1.5"
                  >
                    {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    حفظ كمسودة
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleSavePackage(true)}
                    disabled={isSaving}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5"
                  >
                    {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    نشر الدرس والتمارين للطلاب
                  </Button>
                </div>
              </div>

              {/* Lesson Preview */}
              <Card className="border-slate-200">
                <CardContent className="p-6 space-y-5">
                  <div className="border-b border-slate-100 pb-4 space-y-1">
                    <h3 className="text-xl font-black font-cairo text-slate-900">
                      {lessonTitleInput || generatedPkg.suggestedLessonTitle}
                    </h3>
                    <MathMarkdown content={generatedPkg.structuredContent.coreConcept} className="prose-sm text-slate-700" />
                  </div>

                  {/* 4 Levels Switcher Preview */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'quick', label: '1. سريع' },
                          { id: 'simplified', label: '2. مبسط' },
                          { id: 'detailed', label: '3. تفصيلي' },
                          { id: 'advanced', label: '4. متقدم' },
                        ] as const
                      ).map((lvl) => (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => setActivePreviewLevel(lvl.id)}
                          className={cn(
                            'px-3 py-1 rounded-lg text-xs font-bold border transition-all',
                            activePreviewLevel === lvl.id
                              ? 'bg-primary-600 text-white border-primary-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          )}
                        >
                          {lvl.label}
                        </button>
                      ))}
                    </div>
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 max-h-72 overflow-y-auto">
                      <MathMarkdown
                        content={
                          generatedPkg.structuredContent.explanationLevels?.[activePreviewLevel] ||
                          generatedPkg.structuredContent.detailedExplanation
                        }
                        className="prose-sm"
                      />
                    </div>
                  </div>

                  {/* Formulas Preview */}
                  {generatedPkg.structuredContent.formulas?.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-900">القوانين المستخلصة:</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {generatedPkg.structuredContent.formulas.map((f, idx) => (
                          <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5">
                            <div className="text-xs font-bold text-slate-800">{f.title}</div>
                            <div className="bg-slate-50 p-2 rounded-lg text-center">
                              <MathMarkdown mathOnlyDisplay content={f.latex} />
                            </div>
                            <div className="text-[11px] text-slate-600">
                              <MathMarkdown inline content={f.meaning} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Worked Example */}
                  {generatedPkg.structuredContent.workedExample && (
                    <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-3">
                      <h4 className="text-xs font-bold text-indigo-950">المثال المحلول خطوة بخطوة:</h4>
                      <MathMarkdown content={generatedPkg.structuredContent.workedExample.problem} className="prose-sm" />
                      <div className="space-y-2">
                        {generatedPkg.structuredContent.workedExample.steps.map((st) => (
                          <div key={st.stepNumber} className="bg-white p-3 rounded-lg border border-indigo-100 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <strong className="text-slate-900">
                                خطوة {st.stepNumber}: <MathMarkdown inline content={st.action} />
                              </strong>
                              <span className="text-[11px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                                لماذا؟ <MathMarkdown inline content={st.why} />
                              </span>
                            </div>
                            <MathMarkdown mathOnlyDisplay content={st.math} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Practice Questions */}
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-emerald-600" />
                      التمارين التدريبية المستخرجة والمولدة ({generatedPkg.practiceQuestions.length})
                    </h4>

                    {generatedPkg.practiceQuestions.map((q, qIdx) => {
                      const isExp = Boolean(expandedQuestionIdx[qIdx]);
                      return (
                        <div key={qIdx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={q.included}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setGeneratedPkg((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          practiceQuestions: prev.practiceQuestions.map((item, i) =>
                                            i === qIdx ? { ...item, included: checked } : item
                                          ),
                                        }
                                      : prev
                                  );
                                }}
                                className="w-4 h-4 rounded text-emerald-600"
                              />
                              <span>تمرين #{qIdx + 1}</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                {q.difficulty}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedQuestionIdx((prev) => ({ ...prev, [qIdx]: !prev[qIdx] }))
                              }
                              className="text-xs font-bold text-primary-700 flex items-center gap-1"
                            >
                              {isExp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              {isExp ? 'إخفاء الحل' : 'عرض الحل الكامل'}
                            </button>
                          </div>

                          <MathMarkdown content={q.questionText} className="prose-sm text-slate-900" />

                          {isExp && (
                            <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                              {q.options?.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {q.options.map((opt, oi) => (
                                    <div
                                      key={oi}
                                      className={cn(
                                        'p-2 rounded border',
                                        opt === q.correctAnswer
                                          ? 'border-emerald-500 bg-emerald-50 font-bold text-emerald-900'
                                          : 'border-slate-200'
                                      )}
                                    >
                                      <MathMarkdown inline content={opt} />
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="pt-1">
                                <strong className="text-slate-900 block mb-1">خطوات الحل:</strong>
                                <MathMarkdown content={q.solution} className="prose-xs" />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center text-slate-400 space-y-3 bg-white">
              <FileText className="w-12 h-12 mx-auto text-slate-300" />
              <p className="font-bold text-slate-700 text-sm">بانتظار مصدر الكتاب لبناء الدرس</p>
              <p className="text-xs max-w-md mx-auto leading-relaxed">
                اختر صفحات الكتاب أو ارفع ملف PDF من اليمين، وسيقوم الذكاء الاصطناعي تلقائياً باستخلاص المعادلات والرموز وبناء الدرس الكامل مع الأمثلة المحلولة والتمارين.
              </p>
            </div>
          )}
        </div>
      </div>

      <GoogleDrivePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        mode="single"
        title="استيراد ملف PDF للكتاب الدراسي من Google Drive"
        subtitle="اختر ملف PDF ليتم قراءته وتوليد الدرس والمعادلات والتمارين منه تلقائياً"
        onFilesImported={(files) => {
          if (files[0]) setPdfFile(files[0]);
          setDrivePickerOpen(false);
        }}
      />
        </div>
      )}
    </div>
  );
}
