import React, { useEffect, useRef, useState } from 'react';
import { curriculumService } from '../../services/curriculumService';
import {
  BatchPdfUploadProgress,
  ProcessDrivePdfResponse,
  drivePdfPipelineService,
} from '../../services/drivePdfPipelineService';
import { MAX_LARGE_UPLOAD_BYTES, formatFileSizeAr } from '../../services/chunkedUploadService';
import { DriveFileItem } from '../../services/googleWorkspaceService';
import { formatSafeDate } from '../../lib/dateUtils';
import {
  Chapter,
  CommonMistakeGuidanceItem,
  DrivePdfExtraction,
  ExtractedConceptItem,
  ExtractedMathEquation,
  Lesson,
  MinisterialRound,
  TopicBreakdownItem,
  Unit,
} from '../../types';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Compass,
  Database,
  FileText,
  HardDrive,
  HelpCircle,
  Layers,
  Lightbulb,
  ListChecks,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';
import { Input } from '../ui/Input';
import { MathMarkdown } from '../ui/MathMarkdown';
import { UploadProgressCard } from '../ui/UploadProgressCard';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';

const SOURCE_TYPE_OPTIONS: Array<{
  value: 'textbook' | 'ministerial' | 'solutions' | 'general_math';
  label: string;
}> = [
  { value: 'textbook', label: 'كتاب مدرسي / فصل منهجي' },
  { value: 'ministerial', label: 'أسئلة وزارية رسمية' },
  { value: 'solutions', label: 'حلول نموذجية كاملة' },
  { value: 'general_math', label: 'ملزمة أو مصدر رياضيات عام' },
];

interface DrivePdfGeminiExtractorTabProps {
  externalResult?: ProcessDrivePdfResponse | null;
}

export function DrivePdfGeminiExtractorTab({ externalResult }: DrivePdfGeminiExtractorTabProps) {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [extractionsHistory, setExtractionsHistory] = useState<DrivePdfExtraction[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);

  // Source input mode: direct local PDF upload OR Google Drive
  const [uploadChannel, setUploadChannel] = useState<'local_upload' | 'google_drive'>('local_upload');
  const [selectedLocalFiles, setSelectedLocalFiles] = useState<File[]>([]);
  const [selectedDriveFiles, setSelectedDriveFiles] = useState<DriveFileItem[]>([]);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);

  // Extraction configuration
  const [sourceType, setSourceType] = useState<'textbook' | 'ministerial' | 'solutions' | 'general_math'>('textbook');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [defaultYear, setDefaultYear] = useState<number>(new Date().getFullYear());
  const [defaultRound, setDefaultRound] = useState<MinisterialRound>('first');
  const [publishImmediately, setPublishImmediately] = useState(false);

  // Execution state
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<BatchPdfUploadProgress | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [isPublishingId, setIsPublishingId] = useState<string | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
  const [isLoadingDetailId, setIsLoadingDetailId] = useState<string | null>(null);

  // Active viewed extraction results
  const [activeExtraction, setActiveExtraction] = useState<DrivePdfExtraction | null>(null);
  const [extractedEquations, setExtractedEquations] = useState<ExtractedMathEquation[]>([]);
  const [extractedQuestions, setExtractedQuestions] = useState<Array<Record<string, any>>>([]);
  const [activeResultView, setActiveResultView] = useState<
    'topics' | 'concepts' | 'equations' | 'questions' | 'guidance'
  >('topics');
  const [topicExplainStyleById, setTopicExplainStyleById] = useState<
    Record<string, 'simple' | 'analogy' | 'recipe' | 'tips'>
  >({});
  const [expandedQuestionIdx, setExpandedQuestionIdx] = useState<Record<number, boolean>>({ 0: true });

  // Ministerial -> Exam Question Generator state
  const [genCount, setGenCount] = useState<number>(3);
  const [genDifficulty, setGenDifficulty] = useState<'mixed' | 'easy' | 'medium' | 'hard'>('mixed');
  const [genType, setGenType] = useState<'multiple_choice' | 'essay' | 'numerical'>('multiple_choice');
  const [genFocusNote, setGenFocusNote] = useState<string>('');
  const [genPublish, setGenPublish] = useState<boolean>(true);
  const [isGeneratingExam, setIsGeneratingExam] = useState<boolean>(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    requiresReauth?: boolean;
  } | null>(null);

  useEffect(() => {
    async function loadInitial() {
      setIsInitialLoading(true);
      try {
        const [chs, history] = await Promise.all([
          curriculumService.getChapters(true),
          drivePdfPipelineService.listExtractions(20).catch(() => []),
        ]);
        setChapters(chs);
        setExtractionsHistory(history);
      } catch (err) {
        console.error('Error loading Drive PDF extractor tab:', err);
      } finally {
        setIsInitialLoading(false);
      }
    }
    loadInitial();
  }, []);

  const pickDefaultResultTab = (
    ext: DrivePdfExtraction | null,
    eqs: ExtractedMathEquation[],
    qs: Array<Record<string, any>>
  ): 'topics' | 'concepts' | 'equations' | 'questions' | 'guidance' => {
    if (ext?.topicsBreakdown && ext.topicsBreakdown.length > 0) return 'topics';
    if (ext?.extractedConcepts && ext.extractedConcepts.length > 0) return 'concepts';
    if (qs.length > 0) return 'questions';
    if (eqs.length > 0) return 'equations';
    return 'guidance';
  };

  useEffect(() => {
    if (!externalResult || !externalResult.extraction) return;
    setActiveExtraction(externalResult.extraction);
    setExtractedEquations(externalResult.equations || []);
    setExtractedQuestions(externalResult.questions || []);
    setActiveResultView(
      pickDefaultResultTab(
        externalResult.extraction,
        externalResult.equations || [],
        externalResult.questions || []
      )
    );
    setExpandedQuestionIdx({ 0: true });
    void refreshHistory();
  }, [externalResult]);

  useEffect(() => {
    if (!selectedChapterId) {
      setUnits([]);
      setSelectedUnitId('');
      setLessons([]);
      setSelectedLessonId('');
      return;
    }
    curriculumService
      .getUnits(selectedChapterId, true)
      .then((list) => {
        setUnits(list);
        setSelectedUnitId('');
      })
      .catch(() => setUnits([]));
  }, [selectedChapterId]);

  useEffect(() => {
    if (!selectedUnitId) {
      setLessons([]);
      setSelectedLessonId('');
      return;
    }
    curriculumService
      .getLessons(selectedUnitId, true)
      .then((list) => {
        setLessons(list);
        setSelectedLessonId('');
      })
      .catch(() => setLessons([]));
  }, [selectedUnitId]);

  const refreshHistory = async () => {
    const list = await drivePdfPipelineService.listExtractions(20).catch(() => []);
    setExtractionsHistory(list);
  };

  const handleLocalFilePick = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const valid = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (valid.length === 0) {
      setFeedback({ type: 'error', text: 'يرجى اختيار ملفات بصيغة PDF فقط.' });
      return;
    }
    const oversized = valid.find((f) => f.size > MAX_LARGE_UPLOAD_BYTES);
    if (oversized) {
      setFeedback({
        type: 'error',
        text: `الملف "${oversized.name}" (${formatFileSizeAr(oversized.size)}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`,
      });
      return;
    }
    setSelectedLocalFiles((prev) => {
      const merged = [...prev];
      for (const file of valid) {
        if (!merged.some((m) => m.name === file.name && m.size === file.size)) {
          merged.push(file);
        }
      }
      return merged.slice(0, 3);
    });
    setFeedback(null);
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleRunBackendExtraction = async () => {
    setFeedback(null);
    if (uploadChannel === 'local_upload' && selectedLocalFiles.length === 0) {
      setFeedback({ type: 'error', text: 'يرجى إرفاق ملف PDF واحد على الأقل من جهازك أولاً.' });
      return;
    }
    if (uploadChannel === 'google_drive' && selectedDriveFiles.length === 0) {
      setFeedback({ type: 'error', text: 'يرجى تحديد ملف PDF واحد على الأقل من Google Drive أولاً.' });
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsProcessing(true);
    setUploadProgress(null);
    try {
      const commonOpts = {
        sourceType,
        subjectName: 'الرياضيات',
        gradeLabel: 'السادس الإعدادي العلمي',
        chapterId: selectedChapterId || undefined,
        unitId: selectedUnitId || undefined,
        lessonId: selectedLessonId || undefined,
        defaultYear: sourceType === 'ministerial' || sourceType === 'solutions' ? defaultYear : undefined,
        defaultRound: sourceType === 'ministerial' || sourceType === 'solutions' ? defaultRound : undefined,
        publishImmediately,
      };

      const response =
        uploadChannel === 'local_upload'
          ? await drivePdfPipelineService.uploadAndProcessPdfs(selectedLocalFiles, {
              ...commonOpts,
              onProgress: setUploadProgress,
              signal: controller.signal,
            })
          : await drivePdfPipelineService.processDrivePdfs({
              fileIds: selectedDriveFiles.slice(0, 6).map((f) => f.id),
              ...commonOpts,
            });

      setActiveExtraction(response.extraction);
      setExtractedEquations(response.equations || []);
      setExtractedQuestions(response.questions || []);
      setActiveResultView(
        pickDefaultResultTab(response.extraction, response.equations || [], response.questions || [])
      );
      setExpandedQuestionIdx({ 0: true });

      await refreshHistory();

      const partialWarn =
        response.failedCount > 0 ? ` (تعذر معالجة ${response.failedCount} ملف)` : '';

      const topicsCount = response.extraction?.topicsBreakdown?.length || 0;
      const conceptsCount = response.extraction?.extractedConcepts?.length || 0;
      setFeedback({
        type: 'success',
        text: `تمت المعالجة الذكية بنجاح: ${topicsCount} موضوعاً مفصّلاً و ${conceptsCount} شروحات/أمثلة و ${response.totalEquations} معادلة و ${response.totalQuestions} سؤال حُفظت في المنصة${partialWarn}.`,
      });
    } catch (err: any) {
      const requiresReauth =
        Boolean(err?.requiresReauth) ||
        err?.code === 'GOOGLE_TOKEN_EXPIRED' ||
        err?.code === 'GOOGLE_AUTH_REQUIRED' ||
        err?.code === 'GOOGLE_SCOPE_INSUFFICIENT';
      setFeedback({
        type: 'error',
        text:
          err?.name === 'AbortError'
            ? 'تم إلغاء رفع الملفات والتحليل بناءً على طلبك.'
            : err?.message || 'تعذر إتمام المعالجة الذكية لملفات PDF.',
        requiresReauth,
      });
    } finally {
      uploadAbortRef.current = null;
      setIsProcessing(false);
      setUploadProgress(null);
    }
  };

  const handleGenerateExamFromMinisterial = async () => {
    if (!activeExtraction) return;
    setIsGeneratingExam(true);
    setFeedback(null);
    try {
      const res = await drivePdfPipelineService.generateExamFromMinisterial({
        extractionId: activeExtraction.id,
        count: genCount,
        targetDifficulty: genDifficulty,
        questionType: genType,
        focusNote: genFocusNote.trim() || undefined,
        publishImmediately: genPublish,
      });

      const created = Array.isArray(res.generatedQuestions) ? res.generatedQuestions : [];
      if (created.length > 0) {
        setExtractedQuestions((prev) => [...created, ...prev]);
        setActiveExtraction((prev) =>
          prev
            ? {
                ...prev,
                generatedPracticeCount: (prev.generatedPracticeCount || 0) + created.length,
              }
            : prev
        );
        setExpandedQuestionIdx({ 0: true });
        await refreshHistory();
      }

      setFeedback({
        type: 'success',
        text: `تم إنشاء ${created.length} أسئلة اختبارية جديدة بناءً على الأسئلة الوزارية وحفظها في بنك الأسئلة مع ملاحظات الأخطاء المتدرجة.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'تعذر توليد أسئلة اختبارية من الأسئلة الوزارية.',
      });
    } finally {
      setIsGeneratingExam(false);
    }
  };

  const handleViewHistoryItem = async (extractionId: string) => {
    setIsLoadingDetailId(extractionId);
    setFeedback(null);
    try {
      const detail = await drivePdfPipelineService.getExtractionDetail(extractionId);
      setActiveExtraction(detail.extraction);
      setExtractedEquations(detail.equations || []);
      setExtractedQuestions(detail.questions || []);
      setActiveResultView(
        pickDefaultResultTab(detail.extraction, detail.equations || [], detail.questions || [])
      );
      setExpandedQuestionIdx({ 0: true });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر تحميل تفاصيل السجل.' });
    } finally {
      setIsLoadingDetailId(null);
    }
  };

  const handleTogglePublish = async (ext: DrivePdfExtraction) => {
    const nextStatus = ext.status === 'published' ? 'draft' : 'published';
    setIsPublishingId(ext.id);
    setFeedback(null);
    try {
      const res = await drivePdfPipelineService.publishExtraction(ext.id, nextStatus);
      await refreshHistory();
      if (activeExtraction?.id === ext.id) {
        setActiveExtraction({
          ...activeExtraction,
          status: nextStatus === 'published' ? 'published' : 'completed',
        });
        setExtractedEquations((prev) =>
          prev.map((eq) => ({
            ...eq,
            status: nextStatus,
            isPublished: nextStatus === 'published',
          }))
        );
      }
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'published'
            ? `تم نشر ${res.updatedEquations} معادلة و ${res.updatedQuestions} سؤال للطلاب.`
            : `تمت إعادة ${res.updatedEquations} معادلة و ${res.updatedQuestions} سؤال إلى وضع المسودة.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر تحديث حالة النشر.' });
    } finally {
      setIsPublishingId(null);
    }
  };

  const handleDeleteExtraction = async (extractionId: string) => {
    setIsDeletingId(extractionId);
    setFeedback(null);
    try {
      await drivePdfPipelineService.deleteExtraction(extractionId);
      setExtractionsHistory((prev) => prev.filter((item) => item.id !== extractionId));
      if (activeExtraction?.id === extractionId) {
        setActiveExtraction(null);
        setExtractedEquations([]);
        setExtractedQuestions([]);
      }
      setFeedback({
        type: 'success',
        text: 'تم حذف السجل وكافة المعادلات والأسئلة المرتبطة به من Firestore.',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر حذف السجل.' });
    } finally {
      setIsDeletingId(null);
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
      {/* Header Banner */}
      <div className="bg-slate-900 text-white p-6 rounded-2xl border border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-amber-300">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>محرك التحليل الأكاديمي موضوعاً بموضوع — رفع PDF مباشر أو عبر Google Drive</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-black font-cairo">
          تحليل ملفات PDF وتصنيفها وشرح كل موضوع بأبسط صورة ممكنة
        </h2>
        <p className="text-slate-300 text-xs sm:text-sm max-w-3xl leading-relaxed">
          ارفع ملفات PDF من جهازك أو استوردها من Google Drive؛ يتعامل النظام مع كل موضوع على حدة، يصنّفه ضمن الفصل والوحدة، يستخرج القوانين والأسئلة الوزارية، ويقدّم شرحاً مبسطاً وتشبيهاً واقعياً ووصفة حل عملية لكل موضوع.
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
          <div className="flex items-center gap-2 shrink-0">
            {feedback.type === 'error' && feedback.requiresReauth && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDrivePickerOpen(true)}
                className="h-7 px-2.5 text-xs border-rose-300 bg-white text-rose-900 hover:bg-rose-100"
              >
                إعادة تفويض Google Drive
              </Button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline shrink-0"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Controls */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-4">
              <div className="space-y-3 border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  1. مصدر ملفات PDF
                </h3>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setUploadChannel('local_upload')}
                    className={cn(
                      'py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all',
                      uploadChannel === 'local_upload'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    رفع PDF مباشر
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadChannel('google_drive')}
                    className={cn(
                      'py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all',
                      uploadChannel === 'google_drive'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    Google Drive
                  </button>
                </div>
              </div>

              {uploadChannel === 'local_upload' ? (
                <div className="space-y-3">
                  <label className="block border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 rounded-xl p-5 text-center cursor-pointer transition-colors">
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      multiple
                      onChange={(e) => {
                        handleLocalFilePick(e.target.files);
                        e.currentTarget.value = '';
                      }}
                      className="hidden"
                    />
                    <Upload className="w-7 h-7 mx-auto text-indigo-600 mb-2" />
                    <div className="text-xs font-bold text-slate-900">
                      اضغط لاختيار ملفات PDF من جهازك
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      حتى 3 ملفات في الدفعة — يدعم الملفات الضخمة حتى 1 جيجابايت (1024 ميجابايت) للملف الواحد
                    </div>
                  </label>

                  {selectedLocalFiles.length > 0 && (
                    <div className="space-y-2">
                      {selectedLocalFiles.map((file) => (
                        <div
                          key={`${file.name}_${file.size}`}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                            <span className="font-bold text-slate-900 truncate">{file.name}</span>
                            <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                              ({formatFileSizeAr(file.size)})
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() =>
                              setSelectedLocalFiles((prev) =>
                                prev.filter((f) => !(f.name === file.name && f.size === file.size))
                              )
                            }
                            className="text-slate-400 hover:text-rose-600 text-xs font-bold shrink-0 disabled:opacity-40"
                          >
                            إزالة
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setDrivePickerOpen(true)}
                    className="w-full text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    تصفح واختيار ملفات PDF من Google Drive
                  </Button>

                  {selectedDriveFiles.length === 0 ? (
                    <div className="border-2 border-dashed border-slate-200 bg-slate-50 rounded-xl p-5 text-center text-xs text-slate-500">
                      لم يتم تحديد أي ملف من Google Drive بعد (حتى 6 ملفات).
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedDriveFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                            <span className="font-bold text-slate-900 truncate">{file.name}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDriveFiles((prev) => prev.filter((f) => f.id !== file.id))
                            }
                            className="text-slate-400 hover:text-rose-600 text-xs font-bold shrink-0"
                          >
                            إزالة
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="border-t border-slate-100 pt-4 space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-indigo-600" />
                  2. التصنيف والربط المنهجي الاختياري
                </h3>

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">نوع مصدر الملفات:</label>
                  <select
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value as any)}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                  >
                    {SOURCE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(sourceType === 'ministerial' || sourceType === 'solutions') && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        السنة الاسترشادية:
                      </label>
                      <Input
                        type="number"
                        min={1995}
                        max={2035}
                        value={defaultYear}
                        onChange={(e) => setDefaultYear(Number(e.target.value) || new Date().getFullYear())}
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        الدور:
                      </label>
                      <select
                        value={defaultRound}
                        onChange={(e) => setDefaultRound(e.target.value as MinisterialRound)}
                        className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="first">الدور الأول</option>
                        <option value="second">الدور الثاني</option>
                        <option value="third">الدور الثالث</option>
                        <option value="preliminary">التمهيدي</option>
                        <option value="supplementary">الدور التكميلي</option>
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-600 block mb-1">
                    الفصل (اختياري — يُطابق تلقائياً إن تُرك دون تحديد):
                  </label>
                  <select
                    value={selectedChapterId}
                    onChange={(e) => setSelectedChapterId(e.target.value)}
                    className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">مطابقة تلقائية ذكية بالذكاء الاصطناعي</option>
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedChapterId && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">الوحدة:</label>
                      <select
                        value={selectedUnitId}
                        onChange={(e) => setSelectedUnitId(e.target.value)}
                        className="w-full text-xs p-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="">تلقائي</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">الدرس:</label>
                      <select
                        value={selectedLessonId}
                        onChange={(e) => setSelectedLessonId(e.target.value)}
                        className="w-full text-xs p-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="">تلقائي</option>
                        {lessons.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={publishImmediately}
                    onChange={(e) => setPublishImmediately(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600"
                  />
                  نشر المعادلات والأسئلة للطلاب مباشرة بعد الحفظ (بدلاً من المسودة)
                </label>
              </div>

              {isProcessing && uploadChannel === 'local_upload' && uploadProgress && (
                <UploadProgressCard
                  fileName={uploadProgress.fileName}
                  uploadedBytes={
                    uploadProgress.stage === 'analyzing'
                      ? uploadProgress.overallTotalBytes
                      : uploadProgress.fileProgress?.uploadedBytes ?? uploadProgress.overallUploadedBytes
                  }
                  totalBytes={
                    uploadProgress.stage === 'analyzing'
                      ? uploadProgress.overallTotalBytes
                      : uploadProgress.fileProgress?.totalBytes ?? uploadProgress.overallTotalBytes
                  }
                  percent={uploadProgress.overallPercent}
                  speedBytesPerSec={uploadProgress.fileProgress?.speedBytesPerSec}
                  etaSeconds={uploadProgress.fileProgress?.etaSeconds}
                  currentChunk={uploadProgress.fileProgress?.currentChunk}
                  totalChunks={uploadProgress.fileProgress?.totalChunks}
                  fileIndex={uploadProgress.fileIndex}
                  totalFiles={uploadProgress.totalFiles}
                  stageTone={uploadProgress.stage === 'analyzing' ? 'analyzing' : 'uploading'}
                  stageText={
                    uploadProgress.stage === 'analyzing'
                      ? 'اكتمل الرفع — جاري التحليل الذكي للموضوعات والمعادلات بـ Gemini AI...'
                      : uploadProgress.fileProgress?.stageLabel || 'جاري رفع الملف...'
                  }
                  onCancel={handleCancelUpload}
                />
              )}

              <Button
                type="button"
                onClick={handleRunBackendExtraction}
                disabled={
                  isProcessing ||
                  (uploadChannel === 'local_upload'
                    ? selectedLocalFiles.length === 0
                    : selectedDriveFiles.length === 0)
                }
                className="w-full gap-2 text-xs py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {uploadProgress?.stage === 'uploading'
                      ? `جاري رفع الملف (${uploadProgress.overallPercent}%)...`
                      : 'جاري التحليل موضوعاً بموضوع والشرح المبسط...'}
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    بدء التحليل الذكي والتصنيف موضوعاً بموضوع
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* Stored Extractions History */}
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-600" />
                سجل المعالجات المخزنة في Firestore ({extractionsHistory.length})
              </h3>

              {extractionsHistory.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  لا توجد عمليات استخلاص مخزنة بعد.
                </p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {extractionsHistory.map((item) => {
                    const isActive = activeExtraction?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'p-3 rounded-xl border text-xs space-y-2 transition-all',
                          isActive
                            ? 'border-indigo-500 bg-indigo-50/50'
                            : 'border-slate-200 bg-white'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{item.fileName}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {item.equationsCount} معادلة • {item.questionsCount} سؤال •{' '}
                              {formatSafeDate(item.createdAt)}
                            </div>
                          </div>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-bold shrink-0',
                              item.status === 'published'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            )}
                          >
                            {item.status === 'published' ? 'منشور' : 'مسودة'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleViewHistoryItem(item.id)}
                            disabled={isLoadingDetailId === item.id}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            {isLoadingDetailId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              'عرض المخرجات'
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleTogglePublish(item)}
                            disabled={isPublishingId === item.id}
                            className="h-7 px-2.5 text-[11px] gap-1"
                          >
                            {isPublishingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            )}
                            {item.status === 'published' ? 'إرجاع لمسودة' : 'نشر الكل'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleDeleteExtraction(item.id)}
                            disabled={isDeletingId === item.id}
                            className="h-7 px-2 text-[11px] text-rose-700 border-rose-200 hover:bg-rose-50"
                          >
                            {isDeletingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Preview Area */}
        <div className="lg:col-span-7 space-y-4">
          {activeExtraction ? (
            <Card className="border-slate-200">
              <CardContent className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <h3 className="text-lg font-black font-cairo text-slate-900">
                      {activeExtraction.fileName}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {activeExtraction.documentSummary}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleTogglePublish(activeExtraction)}
                      disabled={isPublishingId === activeExtraction.id}
                      className={cn(
                        'text-xs gap-1.5 text-white',
                        activeExtraction.status === 'published'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      )}
                    >
                      {isPublishingId === activeExtraction.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      {activeExtraction.status === 'published'
                        ? 'تحويل المخرجات إلى مسودة'
                        : 'اعتماد ونشر المخرجات للطلاب'}
                    </Button>
                  </div>
                </div>

                {/* Switch between Topic-by-Topic Breakdown, Concepts, Equations, Questions, and Mistake Guidance */}
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setActiveResultView('topics')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                      activeResultView === 'topics'
                        ? 'bg-white text-indigo-800 shadow-2xs'
                        : 'text-slate-600'
                    )}
                  >
                    الموضوعات والشرح المبسط ({activeExtraction.topicsBreakdown?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveResultView('concepts')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                      activeResultView === 'concepts'
                        ? 'bg-white text-sky-800 shadow-2xs'
                        : 'text-slate-600'
                    )}
                  >
                    الشروحات والأمثلة ({activeExtraction.extractedConcepts?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveResultView('equations')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                      activeResultView === 'equations'
                        ? 'bg-white text-indigo-800 shadow-2xs'
                        : 'text-slate-600'
                    )}
                  >
                    المعادلات ({extractedEquations.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveResultView('questions')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                      activeResultView === 'questions'
                        ? 'bg-white text-emerald-800 shadow-2xs'
                        : 'text-slate-600'
                    )}
                  >
                    الأسئلة الوزارية والمولدة ({extractedQuestions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveResultView('guidance')}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                      activeResultView === 'guidance'
                        ? 'bg-white text-rose-800 shadow-2xs'
                        : 'text-slate-600'
                    )}
                  >
                    توجيهات الأخطاء الشائعة ({activeExtraction.commonMistakeGuidance?.length || 0})
                  </button>
                </div>

                {activeResultView === 'topics' ? (
                  !activeExtraction.topicsBreakdown || activeExtraction.topicsBreakdown.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      لا تتوفر بطاقات تصنيف موضوعية مستقلة لهذا السجل (يمكنك إعادة تحليل الملف عبر النظام المحدّث).
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {activeExtraction.topicsBreakdown.map((topicItem: TopicBreakdownItem, idx: number) => {
                        const topicKey = topicItem.id || String(idx);
                        const activeMode = topicExplainStyleById[topicKey] || 'simple';
                        const categoryMap: Record<TopicBreakdownItem['category'], string> = {
                          definition: 'تعريف',
                          theorem: 'مبرهنة',
                          formula: 'قانون وعلاقة',
                          worked_example: 'مثال محلول',
                          ministerial: 'وزاري',
                          practice: 'تمارين',
                          mixed: 'موضوع متكامل',
                        };
                        const diffMap: Record<TopicBreakdownItem['difficultyLevel'], string> = {
                          easy: 'أساسي',
                          medium: 'متوسط',
                          hard: 'متقدم',
                          very_hard: 'تحدي وزاري',
                        };
                        return (
                          <div
                            key={topicKey}
                            className="p-4 rounded-xl border border-slate-200 bg-white space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                              <div className="space-y-1">
                                <div className="text-sm font-black font-cairo text-slate-900">
                                  {idx + 1}. {topicItem.topicTitle}
                                </div>
                                <div className="text-[11px] font-bold text-slate-500">
                                  {topicItem.chapterTitle}
                                  {topicItem.unitTitle ? ` — ${topicItem.unitTitle}` : ''}
                                  {topicItem.sourcePages && topicItem.sourcePages.length > 0
                                    ? ` • ص ${topicItem.sourcePages.join(', ')}`
                                    : ''}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                                  {categoryMap[topicItem.category] || 'موضوع'}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {diffMap[topicItem.difficultyLevel] || 'متوسط'}
                                </span>
                              </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">
                              <MathMarkdown content={topicItem.summaryMarkdown} className="prose-xs" />
                            </div>

                            {topicItem.keyPoints && topicItem.keyPoints.length > 0 && (
                              <div className="space-y-1">
                                <div className="text-[11px] font-bold text-slate-700">الركائز الأساسية للموضوع:</div>
                                <ul className="space-y-1 text-xs text-slate-700 pr-4 list-disc">
                                  {topicItem.keyPoints.map((kp, kIdx) => (
                                    <li key={kIdx}>
                                      <MathMarkdown inline content={kp} />
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* Interactive ultra-simple multi-style teaching selector */}
                            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTopicExplainStyleById((prev) => ({ ...prev, [topicKey]: 'simple' }))
                                  }
                                  className={cn(
                                    'px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all',
                                    activeMode === 'simple'
                                      ? 'bg-indigo-700 text-white'
                                      : 'bg-white text-slate-700 border border-slate-200'
                                  )}
                                >
                                  <Lightbulb className="w-3.5 h-3.5" />
                                  بأبسط صورة
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTopicExplainStyleById((prev) => ({ ...prev, [topicKey]: 'analogy' }))
                                  }
                                  className={cn(
                                    'px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all',
                                    activeMode === 'analogy'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-white text-slate-700 border border-slate-200'
                                  )}
                                >
                                  <Compass className="w-3.5 h-3.5" />
                                  تشبيه من الواقع
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTopicExplainStyleById((prev) => ({ ...prev, [topicKey]: 'recipe' }))
                                  }
                                  className={cn(
                                    'px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all',
                                    activeMode === 'recipe'
                                      ? 'bg-emerald-700 text-white'
                                      : 'bg-white text-slate-700 border border-slate-200'
                                  )}
                                >
                                  <ListChecks className="w-3.5 h-3.5" />
                                  وصفة الحل خطوة بخطوة
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTopicExplainStyleById((prev) => ({ ...prev, [topicKey]: 'tips' }))
                                  }
                                  className={cn(
                                    'px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all',
                                    activeMode === 'tips'
                                      ? 'bg-rose-700 text-white'
                                      : 'bg-white text-slate-700 border border-slate-200'
                                  )}
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  أسرار الوزاري والأفخاخ
                                </button>
                              </div>

                              <div className="bg-white rounded-lg border border-slate-200 p-3 text-xs text-slate-800 leading-relaxed">
                                {activeMode === 'simple' && (
                                  <MathMarkdown
                                    content={
                                      topicItem.explanationModes?.simplePlainArabic ||
                                      topicItem.summaryMarkdown
                                    }
                                    className="prose-xs"
                                  />
                                )}
                                {activeMode === 'analogy' && (
                                  <MathMarkdown
                                    content={
                                      topicItem.explanationModes?.realLifeAnalogy ||
                                      'لا يوجد تشبيه مسجل لهذا الموضوع.'
                                    }
                                    className="prose-xs"
                                  />
                                )}
                                {activeMode === 'recipe' && (
                                  <div className="space-y-1.5">
                                    {topicItem.explanationModes?.stepByStepRecipe &&
                                    topicItem.explanationModes.stepByStepRecipe.length > 0 ? (
                                      topicItem.explanationModes.stepByStepRecipe.map((st, sIdx) => (
                                        <div key={sIdx} className="flex items-start gap-2">
                                          <span className="font-mono font-bold text-emerald-700 shrink-0">
                                            {sIdx + 1}.
                                          </span>
                                          <MathMarkdown inline content={st} />
                                        </div>
                                      ))
                                    ) : (
                                      <span className="text-slate-500">لا توجد خطوات مفصلة.</span>
                                    )}
                                  </div>
                                )}
                                {activeMode === 'tips' && (
                                  <MathMarkdown
                                    content={
                                      topicItem.explanationModes?.examTipsAndShortcuts ||
                                      'لا توجد اختصارات مسجلة لهذا الموضوع.'
                                    }
                                    className="prose-xs"
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : activeResultView === 'concepts' ? (
                  !activeExtraction.extractedConcepts || activeExtraction.extractedConcepts.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      لم تُستخلص شروحات أو أمثلة محلولة مستقلة من هذا الملف.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {activeExtraction.extractedConcepts.map((concept: ExtractedConceptItem, idx: number) => {
                        const chapterName =
                          chapters.find((c) => c.id === concept.chapterId)?.title || '';
                        const kindLabel =
                          concept.kind === 'solved_example'
                            ? 'مثال محلول'
                            : concept.kind === 'definition'
                            ? 'تعريف ومفهوم'
                            : 'شرح منهجي';
                        return (
                          <div
                            key={concept.id || idx}
                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Layers className="w-4 h-4 text-sky-700 shrink-0" />
                                <span className="text-sm font-bold text-slate-900">{concept.title}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold">
                                  {kindLabel}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                                  {concept.topic}
                                </span>
                                {chapterName && (
                                  <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                                    {chapterName}
                                  </span>
                                )}
                              </div>
                            </div>

                            {concept.problemStatement && (
                              <div className="p-3 rounded-lg bg-white border border-sky-200 text-xs">
                                <strong className="text-sky-900 block mb-1">نص المثال:</strong>
                                <MathMarkdown content={concept.problemStatement} className="prose-xs" />
                              </div>
                            )}

                            <div className="text-xs text-slate-800 bg-white rounded-lg border border-slate-200 p-3">
                              <MathMarkdown content={concept.summaryMarkdown} className="prose-xs" />
                            </div>

                            {concept.solutionSteps && concept.solutionSteps.length > 0 && (
                              <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-1.5 text-xs">
                                <strong className="text-emerald-900 block">خطوات حل المثال:</strong>
                                {concept.solutionSteps.map((st, sIdx) => (
                                  <div key={sIdx} className="flex items-start gap-2">
                                    <span className="font-mono font-bold text-emerald-800 shrink-0">
                                      {sIdx + 1}.
                                    </span>
                                    <MathMarkdown inline content={st} />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : activeResultView === 'guidance' ? (
                  !activeExtraction.commonMistakeGuidance || activeExtraction.commonMistakeGuidance.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      لا توجد ملاحظات أخطاء شائعة مسجلة على مستوى هذا الملف بعد.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-bold flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                        ملاحظات توجيهية متدرجة تتوقع أخطاء طلاب السادس الإعدادي من البسيط إلى المعقد
                      </div>
                      {activeExtraction.commonMistakeGuidance.map(
                        (item: CommonMistakeGuidanceItem, idx: number) => {
                          const badgeMeta =
                            item.severity === 'complex'
                              ? {
                                  label: 'خطأ معقد',
                                  cls: 'bg-rose-100 text-rose-900 border-rose-200',
                                  cardCls: 'border-rose-200 bg-rose-50/40',
                                }
                              : item.severity === 'intermediate'
                              ? {
                                  label: 'خطأ متوسط',
                                  cls: 'bg-amber-100 text-amber-900 border-amber-200',
                                  cardCls: 'border-amber-200 bg-amber-50/40',
                                }
                              : {
                                  label: 'خطأ بسيط شائع',
                                  cls: 'bg-sky-100 text-sky-900 border-sky-200',
                                  cardCls: 'border-sky-200 bg-sky-50/40',
                                };
                          return (
                            <div
                              key={idx}
                              className={cn('p-4 rounded-xl border space-y-2 text-xs', badgeMeta.cardCls)}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-black text-slate-900 text-sm">{item.title}</span>
                                <span className={cn('px-2.5 py-0.5 rounded border text-[11px] font-bold', badgeMeta.cls)}>
                                  {badgeMeta.label}
                                </span>
                              </div>
                              <div className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-1">
                                <div className="text-rose-800 font-bold">النمط الخاطئ المتوقع:</div>
                                <MathMarkdown content={item.wrongPattern} className="prose-xs text-slate-800" />
                              </div>
                              <div className="text-slate-700">
                                <strong>لماذا يقع الطالب فيه؟ </strong>
                                <MathMarkdown inline content={item.whyStudentsFallForIt} />
                              </div>
                              <div className="bg-emerald-50 p-2.5 rounded-lg border border-emerald-200 text-emerald-950">
                                <strong className="block mb-1">التوجيه التصحيحي الدقيق:</strong>
                                <MathMarkdown content={item.correctionGuide} className="prose-xs" />
                              </div>
                              {item.checkRule && (
                                <div className="text-[11px] font-bold text-indigo-900">
                                  قاعدة تحقق سريعة: <MathMarkdown inline content={item.checkRule} />
                                </div>
                              )}
                            </div>
                          );
                        }
                      )}
                    </div>
                  )
                ) : activeResultView === 'equations' ? (
                  extractedEquations.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      لم تُستخلص معادلات مستقلة من هذا الملف.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                      {extractedEquations.map((eq, idx) => (
                        <div
                          key={eq.id || idx}
                          className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900">{eq.title}</span>
                            <div className="flex items-center gap-2 text-[11px]">
                              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                                {eq.topic}
                              </span>
                              {eq.sourcePageNumber && (
                                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-mono">
                                  ص {eq.sourcePageNumber}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="bg-white border border-slate-200 rounded-lg p-3 overflow-x-auto">
                            <MathMarkdown mathOnlyDisplay content={eq.formattedMarkdown || eq.latex} />
                          </div>

                          {eq.variables && eq.variables.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {eq.variables.map((v, vIdx) => (
                                <div
                                  key={vIdx}
                                  className="px-2.5 py-1.5 rounded bg-white border border-slate-200 flex items-center gap-2"
                                >
                                  <span className="font-bold text-indigo-700">
                                    <MathMarkdown inline content={`$${v.symbol}$`} />
                                  </span>
                                  <span className="text-slate-700">{v.meaning}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {(eq.explanation || eq.whenToUse || eq.conditions) && (
                            <div className="text-xs text-slate-700 space-y-1">
                              {eq.explanation && (
                                <div>
                                  <strong>الشرح:</strong> <MathMarkdown inline content={eq.explanation} />
                                </div>
                              )}
                              {eq.whenToUse && (
                                <div>
                                  <strong>متى نستخدمها:</strong> <MathMarkdown inline content={eq.whenToUse} />
                                </div>
                              )}
                              {eq.conditions && (
                                <div>
                                  <strong>الشروط:</strong> <MathMarkdown inline content={eq.conditions} />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="space-y-4">
                    {/* Generate New Exam Questions from Extracted Ministerial Questions */}
                    {extractedQuestions.length > 0 && (
                      <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-black text-indigo-950">
                            <Wand2 className="w-4 h-4 text-indigo-700" />
                            توليد أسئلة اختبارية جديدة بناءً على الأسئلة الوزارية المستخرجة
                          </div>
                          {activeExtraction.generatedPracticeCount ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                              تم توليد {activeExtraction.generatedPracticeCount} سؤال سابقاً
                            </span>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                          <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">عدد الأسئلة:</label>
                            <select
                              value={genCount}
                              onChange={(e) => setGenCount(Number(e.target.value))}
                              className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              <option value={2}>سؤالان (2)</option>
                              <option value={3}>3 أسئلة</option>
                              <option value={5}>5 أسئلة</option>
                              <option value={6}>6 أسئلة</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">مستوى الصعوبة:</label>
                            <select
                              value={genDifficulty}
                              onChange={(e) => setGenDifficulty(e.target.value as any)}
                              className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              <option value="mixed">متدرج (سهل + متوسط + متقدم)</option>
                              <option value="easy">أساسي لبناء الثقة</option>
                              <option value="medium">وزاري قياسي</option>
                              <option value="hard">تحدي وقدرات عليا</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">نمط الأسئلة:</label>
                            <select
                              value={genType}
                              onChange={(e) => setGenType(e.target.value as any)}
                              className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              <option value="multiple_choice">اختيار من متعدد (للتدريب التفاعلي)</option>
                              <option value="essay">مقالي / خطوات حل</option>
                              <option value="numerical">إجابة رقمية</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <Input
                            value={genFocusNote}
                            onChange={(e) => setGenFocusNote(e.target.value)}
                            placeholder="توجيه اختياري (مثال: ركز على الجذور التكعيبية أو الثوابت في القطوع)..."
                            className="text-xs bg-white"
                          />
                          <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 shrink-0 px-2">
                            <input
                              type="checkbox"
                              checked={genPublish}
                              onChange={(e) => setGenPublish(e.target.checked)}
                              className="w-3.5 h-3.5 rounded text-indigo-600"
                            />
                            نشر مباشر
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleGenerateExamFromMinisterial}
                            disabled={isGeneratingExam}
                            className="text-xs gap-1.5 bg-indigo-700 hover:bg-indigo-800 text-white shrink-0"
                          >
                            {isGeneratingExam ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                جاري التوليد...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                توليد وحفظ في بنك الأسئلة
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}

                    {extractedQuestions.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500">
                        لم تُستخلص أسئلة رياضية من هذا الملف.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {extractedQuestions.map((q, qIdx) => {
                          const isExpanded = Boolean(expandedQuestionIdx[qIdx]);
                          const isGeneratedFromMin =
                            Array.isArray(q.derivedFromQuestionIds) && q.derivedFromQuestionIds.length > 0;
                          const qGuidance: CommonMistakeGuidanceItem[] = Array.isArray(q.commonMistakeGuidance)
                            ? q.commonMistakeGuidance
                            : [];
                          return (
                            <div
                              key={q.id || qIdx}
                              className={cn(
                                'p-4 rounded-xl border space-y-2.5',
                                isGeneratedFromMin
                                  ? 'border-indigo-200 bg-indigo-50/30'
                                  : 'border-slate-200 bg-slate-50/40'
                              )}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
                                  <HelpCircle className="w-4 h-4 text-emerald-600" />
                                  <span>{q.questionNumberLabel || `سؤال #${qIdx + 1}`}</span>
                                  <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]">
                                    {q.topic}
                                  </span>
                                  {q.isMinisterial && (
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                      وزاري {q.sourceYear || ''}
                                    </span>
                                  )}
                                  {isGeneratedFromMin && (
                                    <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px]">
                                      سؤال اختباري مولّد من الوزاري
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedQuestionIdx((prev) => ({
                                      ...prev,
                                      [qIdx]: !prev[qIdx],
                                    }))
                                  }
                                  className="text-xs font-bold text-primary-700 flex items-center gap-1"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="w-4 h-4" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4" />
                                  )}
                                  {isExpanded ? 'إخفاء الحل' : 'عرض الإجابة والحل والتوجيهات'}
                                </button>
                              </div>

                              <MathMarkdown content={q.questionText} className="prose-sm text-slate-900" />

                              {isExpanded && (
                                <div className="p-3.5 bg-white rounded-lg border border-slate-200 space-y-3 text-xs">
                                  {Array.isArray(q.options) && q.options.length > 0 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                      {q.options.map((opt: string, oIdx: number) => (
                                        <div
                                          key={oIdx}
                                          className="p-2 rounded border border-slate-200 bg-slate-50"
                                        >
                                          <MathMarkdown inline content={opt} />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <div>
                                    <strong className="text-emerald-800">الإجابة النهائية: </strong>
                                    <MathMarkdown inline content={String(q.correctAnswer || '')} />
                                  </div>
                                  <div>
                                    <strong className="text-slate-900 block mb-1">خطوات الحل الكاملة:</strong>
                                    <MathMarkdown content={String(q.solution || '')} className="prose-xs" />
                                  </div>

                                  {qGuidance.length > 0 && (
                                    <div className="border-t border-slate-100 pt-2.5 space-y-2">
                                      <strong className="text-rose-900 flex items-center gap-1.5">
                                        <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                                        الأخطاء الشائعة المتوقعة (بسيط ← متوسط ← معقد):
                                      </strong>
                                      <div className="space-y-1.5">
                                        {qGuidance.map((g, gIdx) => (
                                          <div
                                            key={gIdx}
                                            className="p-2.5 rounded-lg bg-rose-50/60 border border-rose-200 space-y-1"
                                          >
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="font-bold text-slate-900">{g.title}</span>
                                              <span className="px-1.5 py-0.5 rounded bg-white border border-rose-200 text-[10px] font-bold text-rose-800">
                                                {g.severity === 'complex'
                                                  ? 'معقد'
                                                  : g.severity === 'intermediate'
                                                  ? 'متوسط'
                                                  : 'بسيط'}
                                              </span>
                                            </div>
                                            <div className="text-slate-700">
                                              <MathMarkdown inline content={g.wrongPattern} /> —{' '}
                                              <MathMarkdown inline content={g.correctionGuide} />
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center text-slate-400 space-y-3 bg-white">
              <HardDrive className="w-12 h-12 mx-auto text-slate-300" />
              <p className="font-bold text-slate-700 text-sm">
                بانتظار اختيار ملفات PDF من Google Drive للمعالجة الخلفية
              </p>
              <p className="text-xs max-w-md mx-auto leading-relaxed">
                بمجرد اختيار الملفات وتشغيل الخدمة، ستُستخلص المعادلات والأسئلة مباشرة على الخادم وتُحفظ في مجموعات Firestore (`drivePdfExtractions`, `mathEquations`, `questionBank`) وتظهر معاينتها هنا فوراً.
              </p>
            </div>
          )}
        </div>
      </div>

      <GoogleDrivePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        mode="multiple"
        skipDownload={true}
        title="اختيار ملفات PDF من Google Drive للمعالجة الخلفية"
        subtitle="اختر ملفات PDF (الكتاب، الملازم، الأسئلة الوزارية أو الحلول) ليتم تحليلها وحفظها مباشرة في Firestore"
        onFilesImported={(_files, driveItems) => {
          setSelectedDriveFiles((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            driveItems.slice(0, 6).forEach((item) => byId.set(item.id, item));
            return Array.from(byId.values()).slice(0, 6);
          });
          setDrivePickerOpen(false);
        }}
      />
    </div>
  );
}
