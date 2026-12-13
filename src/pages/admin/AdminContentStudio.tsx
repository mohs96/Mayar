import React, { useEffect, useState } from 'react';
import { aiLearningService } from '../../services/aiLearningService';
import { curriculumService } from '../../services/curriculumService';
import { questionBankService } from '../../services/questionBankService';
import { Chapter, Unit, LessonStructuredContent, AiGeneratedQuestion } from '../../types';
import { 
  Sparkles, 
  Loader2, 
  CheckCircle, 
  Save, 
  Eye, 
  FileText, 
  HelpCircle, 
  AlertTriangle, 
  Layers, 
  ShieldCheck,
  Send,
  BookOpen,
  Zap,
  ShieldAlert,
  Database,
  HardDrive
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { MathMarkdown } from '../../components/ui/MathMarkdown';

import { FlashcardsStudioTab } from '../../components/admin/FlashcardsStudioTab';
import { MinisterialImportTab } from '../../components/admin/MinisterialImportTab';
import { TextbookStudioTab } from '../../components/admin/TextbookStudioTab';
import { AiReviewDashboard } from '../../components/admin/AiReviewDashboard';
import { MathAutoPipelineTab } from '../../components/admin/MathAutoPipelineTab';
import { DrivePdfGeminiExtractorTab } from '../../components/admin/DrivePdfGeminiExtractorTab';
import { GoogleDrivePickerModal } from '../../components/admin/GoogleDrivePickerModal';
import { DriveFileItem } from '../../services/googleWorkspaceService';
import {
  ProcessDrivePdfResponse,
  drivePdfPipelineService,
} from '../../services/drivePdfPipelineService';

type StudioMode = 'review_dashboard' | 'drive_extractor' | 'auto_pipeline' | 'flashcards' | 'ministerial' | 'textbook' | 'lesson' | 'question';
type ContentStatus = 'draft' | 'reviewed' | 'approved' | 'published';
type DriveProcessingStatus = 'idle' | 'extracting' | 'converted' | 'error';

interface DriveProcessingState {
  status: DriveProcessingStatus;
  fileName?: string;
  message?: string;
  equationsCount?: number;
  questionsCount?: number;
  requiresReauth?: boolean;
}

export function AdminContentStudio() {
  const [mode, setMode] = useState<StudioMode>('review_dashboard');
  const [contentStatus, setContentStatus] = useState<ContentStatus>('draft');

  // Real Chapters & Units from Firestore
  const [chaptersList, setChaptersList] = useState<Chapter[]>([]);
  const [unitsList, setUnitsList] = useState<Unit[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState('');

  // Lesson Generation Form
  const [lessonTitle, setLessonTitle] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [unitTitle, setUnitTitle] = useState('');
  const [objectives, setObjectives] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedStructuredLesson, setGeneratedStructuredLesson] = useState<LessonStructuredContent | null>(null);

  // Question Generation Form
  const [qTopic, setQTopic] = useState('');
  const [qDifficulty, setQDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [qFocus, setQFocus] = useState('');
  const [generatedQuestion, setGeneratedQuestion] = useState<AiGeneratedQuestion | null>(null);

  // Google Drive -> Backend Processing State
  const [isDrivePickerOpen, setIsDrivePickerOpen] = useState(false);
  const [isProcessingDrivePdf, setIsProcessingDrivePdf] = useState(false);
  const [latestDriveResult, setLatestDriveResult] = useState<ProcessDrivePdfResponse | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveProcessingState>({ status: 'idle' });

  // Success & Error Notifications
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    curriculumService
      .getChapters(true)
      .then((chs) => {
        setChaptersList(chs);
        if (chs.length > 0) {
          setSelectedChapterId(chs[0].id);
          setChapterTitle(chs[0].title);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedChapterId) {
      setUnitsList([]);
      setSelectedUnitId('');
      return;
    }
    const matchedChapter = chaptersList.find((c) => c.id === selectedChapterId);
    if (matchedChapter) {
      setChapterTitle(matchedChapter.title);
    }
    curriculumService
      .getUnits(selectedChapterId, true)
      .then((units) => {
        setUnitsList(units);
        if (units.length > 0) {
          setSelectedUnitId(units[0].id);
          setUnitTitle(units[0].title);
        } else {
          setSelectedUnitId('');
          setUnitTitle('');
        }
      })
      .catch(() => {
        setUnitsList([]);
        setSelectedUnitId('');
      });
  }, [selectedChapterId, chaptersList]);

  const handleGenerateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonTitle) return;
    setIsGenerating(true);
    setSavedSuccess(null);
    setErrorMsg(null);
    try {
      const res = await aiLearningService.generateContentStudio({
        lessonTitle,
        chapterTitle: chapterTitle || 'المنهج الرسمي',
        unitTitle: unitTitle || 'الوحدة التعليمية',
        learningObjectives: objectives.split('\n').filter(Boolean)
      });
      setGeneratedStructuredLesson(res);
      setContentStatus('draft');
    } catch (err: any) {
      setErrorMsg(err?.message || 'فشل توليد محتوى الدرس.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qTopic.trim()) {
      setErrorMsg('يرجى إدخال الموضوع الرياضي للسؤال أولاً.');
      return;
    }
    setIsGenerating(true);
    setSavedSuccess(null);
    setErrorMsg(null);
    try {
      const res = await aiLearningService.generateQuestion({
        topic: qTopic.trim(),
        difficulty: qDifficulty,
        focusArea: qFocus.trim() || qTopic.trim()
      });
      setGeneratedQuestion(res);
      setContentStatus('draft');
    } catch (err: any) {
      setErrorMsg(err?.message || 'فشل توليد السؤال.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePublishLesson = async () => {
    if (!generatedStructuredLesson || !lessonTitle) return;
    if (!selectedChapterId || !selectedUnitId) {
      setErrorMsg('يرجى اختيار الفصل والوحدة من المنهج الفعلي قبل نشر الدرس.');
      return;
    }
    setErrorMsg(null);
    try {
      await curriculumService.addLesson({
        title: lessonTitle,
        slug: lessonTitle.toLowerCase().replace(/\s+/g, '-'),
        chapterId: selectedChapterId,
        unitId: selectedUnitId,
        description: generatedStructuredLesson.coreConcept.slice(0, 150) + '...',
        content: generatedStructuredLesson.detailedExplanation,
        duration: 25,
        order: 99,
        status: 'published',
        learningObjectives: generatedStructuredLesson.beforeYouStart.whatYouWillLearn,
        structuredContent: generatedStructuredLesson
      });
      setContentStatus('published');
      setSavedSuccess('تم اعتماد ونشر الدرس الذكي بنجاح في المنهج!');
    } catch (e: any) {
      setErrorMsg('خطأ في نشر الدرس: ' + (e?.message || 'يرجى المحاولة مرة أخرى.'));
    }
  };

  const handlePublishQuestion = async () => {
    if (!generatedQuestion) return;
    if (!selectedChapterId) {
      setErrorMsg('يرجى اختيار الفصل المستهدف من المنهج قبل نشر السؤال.');
      return;
    }
    setErrorMsg(null);
    try {
      await questionBankService.addQuestion({
        chapterId: selectedChapterId,
        topic: qTopic.trim() || chapterTitle || 'عام',
        questionType: generatedQuestion.questionType as any,
        difficulty: generatedQuestion.difficulty as any,
        questionText: generatedQuestion.questionText,
        options: generatedQuestion.options,
        correctAnswer: generatedQuestion.correctAnswer,
        solution: generatedQuestion.solution,
        explanation: generatedQuestion.explanation,
        hints: generatedQuestion.hints,
        tags: qTopic.trim() ? [qTopic.trim()] : [],
        status: 'published',
        isMinisterial: false
      });
      setContentStatus('published');
      setSavedSuccess('تم اعتماد ونشر السؤال المحكم في بنك الأسئلة!');
    } catch (e: any) {
      setErrorMsg('خطأ في نشر السؤال: ' + (e?.message || 'يرجى المحاولة مرة أخرى.'));
    }
  };

  const openGoogleDrivePicker = () => {
    setErrorMsg(null);
    setSavedSuccess(null);
    setIsDrivePickerOpen(true);
  };

  const handleDriveFileSelectedForBackend = async (
    _files: File[],
    driveItems: DriveFileItem[]
  ) => {
    const selectedFile = driveItems[0];
    if (!selectedFile?.id) return;

    setIsDrivePickerOpen(false);
    setIsProcessingDrivePdf(true);
    setErrorMsg(null);
    setSavedSuccess(null);
    setDriveStatus({
      status: 'extracting',
      fileName: selectedFile.name,
      message: 'جاري سحب الملف من Google Drive واستخراج المعادلات والأسئلة عبر الذكاء الاصطناعي...',
    });

    try {
      const response = await drivePdfPipelineService.processDrivePdfs({
        fileIds: [selectedFile.id],
        sourceType: 'textbook',
        subjectName: 'الرياضيات',
        gradeLabel: 'السادس الإعدادي العلمي',
        chapterId: selectedChapterId || undefined,
        unitId: selectedUnitId || undefined,
      });

      setLatestDriveResult(response);
      setMode('drive_extractor');
      setDriveStatus({
        status: 'converted',
        fileName: selectedFile.name,
        equationsCount: response.totalEquations,
        questionsCount: response.totalQuestions,
        message: 'تم التحويل والاستخلاص بنجاح وحفظ البيانات المهيكلة في Firestore.',
      });
    } catch (err: any) {
      const errText = err?.message || `فشلت معالجة ملف "${selectedFile.name}" عبر الخادم.`;
      const isExpiredOrScope =
        Boolean(err?.requiresReauth) ||
        err?.code === 'GOOGLE_TOKEN_EXPIRED' ||
        err?.code === 'GOOGLE_AUTH_REQUIRED' ||
        err?.code === 'GOOGLE_SCOPE_INSUFFICIENT';
      setDriveStatus({
        status: 'error',
        fileName: selectedFile.name,
        message: errText,
        requiresReauth: isExpiredOrScope,
      });
    } finally {
      setIsProcessingDrivePdf(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl mx-auto pb-12 min-w-0">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 min-w-0">
        <div className="space-y-2.5 min-w-0">
          <h1 className="text-xl sm:text-3xl font-black font-cairo text-slate-900 flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 sm:w-8 sm:h-8 text-primary-600 shrink-0" />
            <span>استوديو المحتوى الذكي</span>
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm">
            أداة للمعلمين ومؤلفي المناهج لتوليد ومراجعة واعتماد الدروس والأسئلة وفق مسار: Draft → Review → Approve → Publish.
          </p>
          <div>
            <Button
              type="button"
              size="sm"
              onClick={openGoogleDrivePicker}
              disabled={isProcessingDrivePdf}
              className="w-full sm:w-auto min-h-[44px] bg-sky-700 hover:bg-sky-800 text-white text-xs gap-2"
            >
              {isProcessingDrivePdf ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <HardDrive className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isProcessingDrivePdf
                  ? 'جاري معالجة ملف Google Drive في الخادم...'
                  : 'اختيار ملف PDF من Google Drive للمعالجة المباشرة'}
              </span>
            </Button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="w-full max-w-full min-w-0 flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 overflow-x-auto no-scrollbar">
          <button
            onClick={() => { setMode('review_dashboard'); setSavedSuccess(null); }}
            className={cn(
              "min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0",
              mode === 'review_dashboard' ? "bg-indigo-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Sparkles className="w-3.5 h-3.5 text-yellow-300" /> مقترحات الذكاء الاصطناعي
          </button>
          <button
            onClick={() => { setMode('drive_extractor'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'drive_extractor' ? "bg-sky-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <HardDrive className="w-3.5 h-3.5" /> استخلاص PDF موضوعاً بموضوع
          </button>
          <button
            onClick={() => { setMode('auto_pipeline'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'auto_pipeline' ? "bg-primary-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Layers className="w-3.5 h-3.5" /> بناء الدرس والتمارين من PDF
          </button>
          <button
            onClick={() => { setMode('flashcards'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'flashcards' ? "bg-amber-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Zap className="w-3.5 h-3.5" /> قبل الامتحان بـ5 د (صور الأخطاء)
          </button>
          <button
            onClick={() => { setMode('ministerial'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'ministerial' ? "bg-emerald-700 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <ShieldAlert className="w-3.5 h-3.5" /> استيراد الوزاريات
          </button>
          <button
            onClick={() => { setMode('textbook'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'textbook' ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <BookOpen className="w-3.5 h-3.5" /> الكتاب المنهجي
          </button>
          <button
            onClick={() => { setMode('lesson'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'lesson' ? "bg-white text-primary-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Sparkles className="w-3.5 h-3.5" /> تأليف درس ذكي
          </button>
          <button
            onClick={() => { setMode('question'); setSavedSuccess(null); }}
            className={cn(
              "px-3.5 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap",
              mode === 'question' ? "bg-white text-primary-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
            )}
          >
            <HelpCircle className="w-3.5 h-3.5" /> توليد سؤال تدريبي
          </button>
        </div>
      </div>

      {driveStatus.status !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'p-4 rounded-xl border transition-all space-y-2.5',
            driveStatus.status === 'extracting'
              ? 'bg-sky-50 border-sky-300 text-sky-950'
              : driveStatus.status === 'converted'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-rose-50 border-rose-300 text-rose-950'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {driveStatus.status === 'extracting' ? (
                <Loader2 className="w-5 h-5 animate-spin text-sky-700 shrink-0" />
              ) : driveStatus.status === 'converted' ? (
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              )}

              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-[11px] font-extrabold px-2 py-0.5 rounded',
                      driveStatus.status === 'extracting'
                        ? 'bg-sky-200/80 text-sky-900'
                        : driveStatus.status === 'converted'
                        ? 'bg-emerald-200/80 text-emerald-900'
                        : 'bg-rose-200/80 text-rose-900'
                    )}
                  >
                    {driveStatus.status === 'extracting'
                      ? 'جاري الاستخراج'
                      : driveStatus.status === 'converted'
                      ? 'تم التحويل'
                      : 'خطأ في المعالجة'}
                  </span>
                  {driveStatus.fileName && (
                    <span className="text-xs font-bold truncate max-w-md">
                      {driveStatus.fileName}
                    </span>
                  )}
                </div>

                <p className="text-xs font-medium opacity-90">
                  {driveStatus.message}
                  {driveStatus.status === 'converted' &&
                    ` (${driveStatus.equationsCount || 0} معادلة رياضية • ${driveStatus.questionsCount || 0} سؤال)`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {driveStatus.status === 'error' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openGoogleDrivePicker}
                  className="h-7 px-2.5 text-xs border-rose-300 text-rose-900 hover:bg-rose-100"
                >
                  {driveStatus.requiresReauth
                    ? 'إعادة تفويض Google Drive'
                    : 'اختيار ملف آخر'}
                </Button>
              )}
              {driveStatus.status !== 'extracting' && (
                <button
                  type="button"
                  onClick={() => setDriveStatus({ status: 'idle' })}
                  className="text-xs font-bold underline opacity-80 hover:opacity-100"
                >
                  إغلاق
                </button>
              )}
            </div>
          </div>

          {driveStatus.status === 'extracting' && (
            <div className="h-1.5 w-full bg-sky-200 rounded-full overflow-hidden">
              <div className="h-full w-2/3 bg-sky-600 rounded-full animate-pulse" />
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl text-rose-900 font-bold text-sm flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      {savedSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 font-bold text-sm flex items-center gap-2">
          <CheckCircle className="w-5 h-5 text-emerald-600" /> {savedSuccess}
        </div>
      )}

      {/* Mode: AI Review Dashboard */}
      {mode === 'review_dashboard' && <AiReviewDashboard />}

      {/* Mode: Backend Google Drive -> Gemini -> Firestore Extractor */}
      {mode === 'drive_extractor' && (
        <DrivePdfGeminiExtractorTab externalResult={latestDriveResult} />
      )}

      {/* Mode: Auto Math PDF Pipeline */}
      {mode === 'auto_pipeline' && <MathAutoPipelineTab />}

      {/* Mode: Flashcards */}
      {mode === 'flashcards' && <FlashcardsStudioTab />}

      {/* Mode: Ministerial Import */}
      {mode === 'ministerial' && <MinisterialImportTab />}

      {/* Mode: Textbook Management */}
      {mode === 'textbook' && <TextbookStudioTab />}

      {/* Mode: Lesson Studio */}
      {mode === 'lesson' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Controls Form */}
          <div className="lg:col-span-4 space-y-4">
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-4">
                <h3 className="font-bold text-slate-800 text-sm">بيانات الدرس المستهدف</h3>
                
                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">عنوان الدرس</label>
                  <Input 
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    placeholder="مثال: الجذور التكعيبية للواحد الصحيح"
                    className="text-xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">الفصل</label>
                  <select
                    value={selectedChapterId}
                    onChange={(e) => setSelectedChapterId(e.target.value)}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">اختر الفصل...</option>
                    {chaptersList.map((ch) => (
                      <option key={ch.id} value={ch.id}>{ch.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">الوحدة</label>
                  <select
                    value={selectedUnitId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setSelectedUnitId(uid);
                      const matched = unitsList.find((u) => u.id === uid);
                      setUnitTitle(matched?.title || '');
                    }}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">اختر الوحدة...</option>
                    {unitsList.map((u) => (
                      <option key={u.id} value={u.id}>{u.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">الأهداف التعليمية (سطر لكل هدف)</label>
                  <textarea 
                    value={objectives}
                    onChange={(e) => setObjectives(e.target.value)}
                    rows={4}
                    placeholder="فهم تعريف الأوميغا وقيمتها&#10;خواص ومجموع قوى أوميغا الثلاثية&#10;تطبيقات في التبسيط الوزاري"
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg focus:outline-none focus:border-primary-500"
                  />
                </div>

                <Button 
                  onClick={handleGenerateLesson}
                  disabled={isGenerating || !lessonTitle}
                  className="w-full gap-2 text-xs"
                >
                  {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {isGenerating ? 'جاري التأليف الذكي للدرس...' : 'توليد مراحل الدرس الذكي كاملة'}
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Preview & Review Area */}
          <div className="lg:col-span-8 space-y-4">
            {generatedStructuredLesson ? (
              <div className="space-y-4">
                {/* Workflow Status Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">حالة المسار:</span>
                    <span className={cn(
                      "text-xs font-bold px-2.5 py-0.5 rounded-full uppercase",
                      contentStatus === 'published' ? "bg-emerald-100 text-emerald-800" :
                      contentStatus === 'approved' ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"
                    )}>
                      {contentStatus}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {contentStatus === 'draft' && (
                      <Button size="sm" variant="outline" onClick={() => setContentStatus('reviewed')} className="text-xs min-h-[38px]">
                        تحديد كـ "تمت المراجعة"
                      </Button>
                    )}
                    {contentStatus === 'reviewed' && (
                      <Button size="sm" variant="outline" onClick={() => setContentStatus('approved')} className="text-xs text-blue-700 min-h-[38px]">
                        اعتماد المحتوى
                      </Button>
                    )}
                    {contentStatus !== 'published' && (
                      <Button size="sm" onClick={handlePublishLesson} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 min-h-[38px]">
                        <ShieldCheck className="w-4 h-4" /> نشر للطلاب في المنهج
                      </Button>
                    )}
                  </div>
                </div>

                {/* Generated Lesson Content Preview */}
                <Card className="border-slate-200">
                  <CardContent className="p-6 space-y-6">
                    <div className="border-b pb-4">
                      <h2 className="text-2xl font-bold font-cairo text-slate-900">{lessonTitle}</h2>
                      <p className="text-sm text-slate-600 mt-1">{generatedStructuredLesson.coreConcept}</p>
                    </div>

                    {/* What You Will Learn */}
                    <div className="bg-slate-50 p-4 rounded-xl text-xs space-y-2">
                      <strong className="text-slate-800">أهداف ومخرجات الدرس:</strong>
                      <ul className="list-disc list-inside text-slate-600">
                        {generatedStructuredLesson.beforeYouStart.whatYouWillLearn.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Detailed Explanation Preview */}
                    <div>
                      <h4 className="font-bold text-sm text-slate-800 mb-2">الشرح التفصيلي بـ LaTeX:</h4>
                      <MathMarkdown content={generatedStructuredLesson.detailedExplanation} className="prose-sm text-slate-800" />
                    </div>

                    {/* Worked Example */}
                    <div className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-3">
                      <h4 className="font-bold text-xs text-indigo-900">المثال المحلول خطوة بخطوة مع التعليل:</h4>
                      <MathMarkdown content={generatedStructuredLesson.workedExample.problem} className="prose-xs text-slate-700 font-medium" />
                      <div className="space-y-2">
                        {generatedStructuredLesson.workedExample.steps.map((st) => (
                          <div key={st.stepNumber} className="text-xs text-slate-800 bg-white p-2.5 rounded-lg border border-indigo-100 space-y-1">
                            <div>
                              <strong>خطوة {st.stepNumber} (<MathMarkdown inline content={st.action} />): </strong>
                              <span className="text-indigo-700">لماذا؟ <MathMarkdown inline content={st.why} /></span>
                            </div>
                            <MathMarkdown mathOnlyDisplay content={st.math} />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Common Mistakes */}
                    <div className="p-4 bg-rose-50/50 rounded-xl border border-rose-100 space-y-2">
                      <h4 className="font-bold text-xs text-rose-900">الأخطاء الشائعة المحددة:</h4>
                      {generatedStructuredLesson.commonMistakes.map((m, idx) => (
                        <div key={idx} className="text-xs text-slate-700">
                          <span className="text-rose-700 font-bold">الخطأ: <MathMarkdown inline content={m.mistake} /></span> | <span className="text-emerald-700">التصحيح: <MathMarkdown inline content={m.correction} /></span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : (
              <div className="border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center text-slate-400 space-y-2">
                <FileText className="w-10 h-10 mx-auto text-slate-300" />
                <p className="font-bold text-slate-600 text-sm">لم يتم توليد أي درس بعد</p>
                <p className="text-xs">املأ البيانات على اليمين واضغط زر التوليد لمراجعة الهيكل الكامل.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode: Question Studio */}
      {mode === 'question' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-4">
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-4">
                <h3 className="font-bold text-slate-800 text-sm">معايير السؤال المطلوب</h3>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">الفصل المستهدف</label>
                  <select
                    value={selectedChapterId}
                    onChange={(e) => setSelectedChapterId(e.target.value)}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white mb-3"
                  >
                    <option value="">اختر الفصل...</option>
                    {chaptersList.map((ch) => (
                      <option key={ch.id} value={ch.id}>{ch.title}</option>
                    ))}
                  </select>
                  <label className="text-xs font-bold text-slate-600 block mb-1">الموضوع الرياضي</label>
                  <Input 
                    value={qTopic}
                    onChange={(e) => setQTopic(e.target.value)}
                    placeholder="أدخل موضوع السؤال..."
                    className="text-xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">المستوى</label>
                  <select 
                    value={qDifficulty} 
                    onChange={(e) => setQDifficulty(e.target.value as any)}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="easy">سهل (تثبيت المفهوم)</option>
                    <option value="medium">متوسط (وزاري معتاد)</option>
                    <option value="hard">متقدم (تحدي وفخاخ)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">التركيز / فكرة السؤال</label>
                  <Input 
                    value={qFocus}
                    onChange={(e) => setQFocus(e.target.value)}
                    className="text-xs"
                  />
                </div>

                <Button 
                  onClick={handleGenerateQuestion}
                  disabled={isGenerating}
                  className="w-full gap-2 text-xs"
                >
                  {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {isGenerating ? 'جاري صياغة وتحكيم السؤال...' : 'توليد سؤال رياضي محكم'}
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-8 space-y-4">
            {generatedQuestion ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <span className="text-xs font-bold text-slate-700">
                    تم التحكيم الرياضي: خالي من التناقضات
                  </span>
                  <Button size="sm" onClick={handlePublishQuestion} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 min-h-[38px]">
                    <CheckCircle className="w-4 h-4" /> اعتماد وإضافة إلى بنك الأسئلة
                  </Button>
                </div>

                <Card className="border-slate-200">
                  <CardContent className="p-6 space-y-5">
                    <MathMarkdown content={generatedQuestion.questionText} className="prose-sm" />

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 block">الخيارات:</span>
                      {generatedQuestion.options?.map((opt, idx) => (
                        <div key={idx} className={cn("p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2", opt === generatedQuestion.correctAnswer ? "border-emerald-500 bg-emerald-50 text-emerald-900 font-bold" : "border-slate-200")}>
                          <MathMarkdown inline content={opt} />
                          {opt === generatedQuestion.correctAnswer && <span>(الإجابة الصحيحة)</span>}
                        </div>
                      ))}
                    </div>

                    <div className="p-4 bg-slate-50 rounded-xl text-xs space-y-2">
                      <strong className="text-slate-900 block">الحل التفصيلي المرفق:</strong>
                      <MathMarkdown content={generatedQuestion.solution} className="prose-xs" />
                    </div>

                    {generatedQuestion.mistakeTrap && (
                      <div className="p-3 bg-amber-50 rounded-lg text-xs text-amber-900 border border-amber-200">
                        ⚠️ <strong>فخ المسألة الشائع:</strong> <MathMarkdown inline content={generatedQuestion.mistakeTrap} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : (
              <div className="border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center text-slate-400 space-y-2">
                <HelpCircle className="w-10 h-10 mx-auto text-slate-300" />
                <p className="font-bold text-slate-600 text-sm">لم يتم توليد أي سؤال بعد</p>
                <p className="text-xs">حدد الموضوع والصعوبة واضغط توليد لمراجعة السؤال قبل نشره.</p>
              </div>
            )}
          </div>
        </div>
      )}

      <GoogleDrivePickerModal
        isOpen={isDrivePickerOpen}
        onClose={() => setIsDrivePickerOpen(false)}
        mode="single"
        skipDownload={true}
        title="اختيار ملف PDF من Google Drive للمعالجة عبر الخادم"
        subtitle="اختر ملف PDF من Google Drive وسيتم تمرير معرفه مباشرة إلى واجهة المعالجة الخلفية (Gemini ← Firestore)"
        onFilesImported={handleDriveFileSelectedForBackend}
      />
    </div>
  );
}
