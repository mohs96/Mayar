import React, { useRef, useState } from 'react';
import {
  IRAQI_G12_SCI_MATH_ED13_PRESET,
  ChapterSlotInput,
  MultiChapterValidationReport,
  validateMultiChapterImportPlan,
} from '../../lib/textbookImportAnalyzer';
import {
  DuplicateWritePolicy,
  PreWriteDedupReport,
  multiChapterImportService,
} from '../../services/multiChapterImportService';
import {
  ChunkedUploadProgress,
  formatFileSizeAr,
} from '../../services/chunkedUploadService';
import {
  Chapter,
  Unit,
  Lesson,
  Textbook,
  EducationalStage,
  GradeLevel,
  AcademicBranch,
  Subject,
  CurriculumBookEdition,
} from '../../types';
import {
  Layers,
  Sparkles,
  Upload,
  CheckCircle,
  AlertTriangle,
  XCircle,
  FileText,
  ScanText,
  Database,
  Download,
  Loader2,
  Hash,
  BookOpen,
  Trash2,
  RefreshCw,
  HardDrive,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Input } from '../ui/Input';
import { UploadProgressCard } from '../ui/UploadProgressCard';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';
import { detectChapterOrderFromFilename } from '../../services/googleWorkspaceService';

interface MultiChapterSlotState extends ChapterSlotInput {
  file: File | null;
  integrityError?: string;
}

interface MultiChapterImporterProps {
  textbooks: Textbook[];
  selectedTextbook: Textbook | null;
  chapters: Chapter[];
  allUnits?: Unit[];
  allLessons: Lesson[];
  stages: EducationalStage[];
  grades: GradeLevel[];
  branches: AcademicBranch[];
  subjects: Subject[];
  bookEditions: CurriculumBookEdition[];
  onImportSaved: (savedTextbookId: string) => Promise<void>;
}

function buildInitialSlots(existingChapters: Chapter[]): MultiChapterSlotState[] {
  return IRAQI_G12_SCI_MATH_ED13_PRESET.chapters.map((bp) => {
    const matched = existingChapters.find(
      (c) => c.id === bp.defaultChapterId || c.order === bp.chapterOrder
    );
    return {
      id: `ch-src-${bp.chapterOrder}`,
      chapterOrder: bp.chapterOrder,
      chapterTitle: matched?.title || bp.titleAr,
      chapterId: matched?.id || bp.defaultChapterId,
      file: null,
      fileName: '',
      fileSize: 0,
      fileHashSha256: '',
      pdfUrl: '',
      totalPdfPages: 0,
      pdfPageOffset: 0,
      detectedSuggestedOffset: null,
      pages: [],
    };
  });
}

export function MultiChapterImporter({
  textbooks,
  selectedTextbook,
  chapters,
  allUnits = [],
  allLessons,
  stages,
  grades,
  branches,
  subjects,
  bookEditions,
  onImportSaved,
}: MultiChapterImporterProps) {
  // Book metadata form state (UI only — never writes automatically)
  const [targetMode, setTargetMode] = useState<'create_new' | 'update_selected'>(
    selectedTextbook ? 'update_selected' : 'create_new'
  );
  const [title, setTitle] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.title);
  const [stageId, setStageId] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.stageId);
  const [gradeId, setGradeId] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.gradeId);
  const [branchId, setBranchId] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.branchId);
  const [subjectId, setSubjectId] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.subjectId);
  const [editionId, setEditionId] = useState('');
  const [editionNumber, setEditionNumber] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.editionNumber);
  const [publicationYear, setPublicationYear] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.publicationYear);
  const [hijriYear, setHijriYear] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.hijriYear);
  const [publisher, setPublisher] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.publisher);
  const [language, setLanguage] = useState(IRAQI_G12_SCI_MATH_ED13_PRESET.language);
  const [expectedChaptersCount, setExpectedChaptersCount] = useState(6);

  // 6 Chapter PDF slots
  const [slots, setSlots] = useState<MultiChapterSlotState[]>(() => buildInitialSlots(chapters));
  const [enableOcrFallback, setEnableOcrFallback] = useState(true);
  const [maxPagesPerPdf, setMaxPagesPerPdf] = useState<number>(0); // 0 = all pages
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressText, setProgressText] = useState<string>('');
  const [report, setReport] = useState<MultiChapterValidationReport | null>(null);
  const [preWriteDedup, setPreWriteDedup] = useState<PreWriteDedupReport | null>(null);
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicateWritePolicy>('skip');
  const [activePreviewChapterOrder, setActivePreviewChapterOrder] = useState<number>(0); // 0 = all
  const [confirmDraftSave, setConfirmDraftSave] = useState(false);
  const [draftStatus, setDraftStatus] = useState<'draft' | 'review'>('draft');
  const [isSaving, setIsSaving] = useState(false);
  const [chapterUploadProgress, setChapterUploadProgress] = useState<{
    chapterOrder: number;
    fileIndex: number;
    totalFiles: number;
    progress: ChunkedUploadProgress;
  } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [drivePickerState, setDrivePickerState] = useState<{
    isOpen: boolean;
    mode: 'single' | 'multiple';
    targetSlotIndex?: number;
  }>({ isOpen: false, mode: 'multiple' });

  const handleLoadApprovedPreset = () => {
    setTitle(IRAQI_G12_SCI_MATH_ED13_PRESET.title);
    setStageId(IRAQI_G12_SCI_MATH_ED13_PRESET.stageId);
    setGradeId(IRAQI_G12_SCI_MATH_ED13_PRESET.gradeId);
    setBranchId(IRAQI_G12_SCI_MATH_ED13_PRESET.branchId);
    setSubjectId(IRAQI_G12_SCI_MATH_ED13_PRESET.subjectId);
    setEditionNumber(IRAQI_G12_SCI_MATH_ED13_PRESET.editionNumber);
    setPublicationYear(IRAQI_G12_SCI_MATH_ED13_PRESET.publicationYear);
    setHijriYear(IRAQI_G12_SCI_MATH_ED13_PRESET.hijriYear);
    setPublisher(IRAQI_G12_SCI_MATH_ED13_PRESET.publisher);
    setLanguage(IRAQI_G12_SCI_MATH_ED13_PRESET.language);
    setExpectedChaptersCount(6);
    setSlots(buildInitialSlots(chapters));
    setReport(null);
    setConfirmDraftSave(false);
    setFeedback({
      type: 'success',
      text: 'تمت تعبئة نموذج بيانات رياضيات السادس العلمي (ط13 — 1447هـ / 2025م) والفصول الستة في الواجهة فقط دون أي تعديل على قاعدة البيانات.',
    });
  };

  const recomputeReport = (updatedSlots: MultiChapterSlotState[]) => {
    const nextReport = validateMultiChapterImportPlan({
      bookTitle: title,
      subjectId,
      gradeId,
      editionNumber,
      publicationYear,
      hijriYear,
      publisher,
      expectedChaptersCount,
      slots: updatedSlots,
      existingChapters: chapters,
      existingTextbooks: textbooks,
      editingTextbookId: targetMode === 'update_selected' ? selectedTextbook?.id : undefined,
    });
    setReport(nextReport);
    return nextReport;
  };

  const handleChapterFileSelected = async (slotIndex: number, file: File | null) => {
    setFeedback(null);
    setPreWriteDedup(null);
    if (!file) {
      const updated = slots.map((s, idx) =>
        idx === slotIndex
          ? {
              ...s,
              file: null,
              fileName: '',
              fileSize: 0,
              fileHashSha256: '',
              totalPdfPages: 0,
              pages: [],
              detectedSuggestedOffset: null,
              integrityError: undefined,
            }
          : s
      );
      setSlots(updated);
      recomputeReport(updated);
      return;
    }

    try {
      const slotHashes = new Map<string, number>();
      slots.forEach((s, idx) => {
        if (idx !== slotIndex && s.fileHashSha256) {
          slotHashes.set(s.fileHashSha256, s.chapterOrder);
        }
      });

      const integrity = await multiChapterImportService.verifyPdfIntegrity(file, {
        existingSlotHashes: slotHashes,
        currentChapterOrder: slots[slotIndex].chapterOrder,
      });

      if (!integrity.isValid) {
        setFeedback({
          type: 'error',
          text: integrity.errorMessage || `فشل التحقق من سلامة ملف PDF (${file.name}).`,
        });
      }

      const updated = slots.map((s, idx) =>
        idx === slotIndex
          ? {
              ...s,
              file: integrity.isValid ? file : null,
              fileName: integrity.isValid ? file.name : '',
              fileSize: integrity.isValid ? file.size : 0,
              fileHashSha256: integrity.isValid ? integrity.fileHashSha256 : '',
              totalPdfPages: integrity.isValid ? integrity.numPages : 0,
              pages: [],
              integrityError: integrity.isValid ? undefined : integrity.errorMessage,
            }
          : s
      );
      setSlots(updated);
      recomputeReport(updated);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'تعذر قراءة والتحقق من ملف PDF.' });
    }
  };

  const handleDriveFilesImported = async (files: File[]) => {
    if (!files || files.length === 0) return;

    if (drivePickerState.mode === 'single' && typeof drivePickerState.targetSlotIndex === 'number') {
      await handleChapterFileSelected(drivePickerState.targetSlotIndex, files[0]);
      setFeedback({
        type: 'success',
        text: `تم استيراد "${files[0].name}" من Google Drive للفصل ${slots[drivePickerState.targetSlotIndex].chapterOrder} والتحقق من سلامته بنجاح.`,
      });
      return;
    }

    // Batch multi-chapter assignment: match by detected chapter order first, then remaining empty slots
    setFeedback(null);
    setPreWriteDedup(null);
    const updated = [...slots];
    const assignedSlotIndices = new Set<number>();
    const remainingFiles: File[] = [];

    for (const file of files) {
      const detectedOrder = detectChapterOrderFromFilename(file.name);
      const targetIdx =
        detectedOrder !== null
          ? updated.findIndex(
              (s, idx) => s.chapterOrder === detectedOrder && !assignedSlotIndices.has(idx)
            )
          : -1;
      if (targetIdx >= 0) {
        assignedSlotIndices.add(targetIdx);
        updated[targetIdx] = { ...updated[targetIdx], file };
      } else {
        remainingFiles.push(file);
      }
    }

    for (const file of remainingFiles) {
      const freeIdx = updated.findIndex(
        (s, idx) => !assignedSlotIndices.has(idx) && !s.file
      );
      const fallbackIdx =
        freeIdx >= 0 ? freeIdx : updated.findIndex((_, idx) => !assignedSlotIndices.has(idx));
      if (fallbackIdx >= 0) {
        assignedSlotIndices.add(fallbackIdx);
        updated[fallbackIdx] = { ...updated[fallbackIdx], file };
      }
    }

    const slotHashes = new Map<string, number>();
    updated.forEach((s, idx) => {
      if (!assignedSlotIndices.has(idx) && s.fileHashSha256) {
        slotHashes.set(s.fileHashSha256, s.chapterOrder);
      }
    });

    const verifiedSlots = [...updated];
    const errorMessages: string[] = [];
    let successCount = 0;

    for (const idx of Array.from(assignedSlotIndices)) {
      const f = verifiedSlots[idx].file;
      if (!f) continue;
      const integrity = await multiChapterImportService.verifyPdfIntegrity(f, {
        existingSlotHashes: slotHashes,
        currentChapterOrder: verifiedSlots[idx].chapterOrder,
      });

      if (integrity.isValid) {
        slotHashes.set(integrity.fileHashSha256, verifiedSlots[idx].chapterOrder);
        verifiedSlots[idx] = {
          ...verifiedSlots[idx],
          file: f,
          fileName: f.name,
          fileSize: f.size,
          fileHashSha256: integrity.fileHashSha256,
          totalPdfPages: integrity.numPages,
          pages: [],
          integrityError: undefined,
        };
        successCount++;
      } else {
        verifiedSlots[idx] = {
          ...verifiedSlots[idx],
          file: null,
          fileName: '',
          fileSize: 0,
          fileHashSha256: '',
          totalPdfPages: 0,
          pages: [],
          integrityError: integrity.errorMessage,
        };
        if (integrity.errorMessage) errorMessages.push(integrity.errorMessage);
      }
    }

    setSlots(verifiedSlots);
    recomputeReport(verifiedSlots);

    if (errorMessages.length > 0) {
      setFeedback({
        type: 'error',
        text: `تم استيراد ${successCount} ملف من Google Drive، مع أخطاء: ${errorMessages.join(' | ')}`,
      });
    } else {
      setFeedback({
        type: 'success',
        text: `تم استيراد ${successCount} ملف PDF من Google Drive وتوزيعها على الفصول والتحقق منها بنجاح! اضغط الآن "فحص ومعاينة الفصول الـ 6 بدون حفظ (Dry-Run)".`,
      });
    }
  };

  const handleApplySuggestedOffset = (chapterOrder: number, suggestedOffset: number) => {
    const updated = slots.map((slot) => {
      if (slot.chapterOrder !== chapterOrder) return slot;
      const updatedPages = slot.pages.map((p) => {
        const applied = p.pdfPageNumber + suggestedOffset;
        const printed = p.detectedPrintedPageNumber ?? (applied > 0 ? applied : p.pdfPageNumber);
        return {
          ...p,
          printedPageNumber: printed,
          printedPageNumberSource:
            p.detectedPrintedPageNumber !== null ? ('detected' as const) : ('offset' as const),
          offsetMismatch:
            p.detectedPrintedPageNumber !== null &&
            p.detectedPrintedPageNumber !== (applied > 0 ? applied : p.pdfPageNumber),
        };
      });
      return {
        ...slot,
        pdfPageOffset: suggestedOffset,
        pages: updatedPages,
      };
    });
    setSlots(updated);
    recomputeReport(updated);
  };

  const handleRunDryRunAnalysis = async () => {
    setIsAnalyzing(true);
    setFeedback(null);
    setConfirmDraftSave(false);
    setPreWriteDedup(null);
    setProgressText('بدء فحص سلامة ملفات الفصول واستخراج الفهرسة المنهجية (Dry-Run)...');

    try {
      const updatedSlots: MultiChapterSlotState[] = [];

      for (const slot of slots) {
        if (!slot.file) {
          updatedSlots.push(slot);
          continue;
        }

        const blueprint = IRAQI_G12_SCI_MATH_ED13_PRESET.chapters.find(
          (b) => b.chapterOrder === slot.chapterOrder
        );

        const indexed = await multiChapterImportService.extractAndIndexChapterPdf({
          slotId: slot.id,
          chapterOrder: slot.chapterOrder,
          chapterTitle: slot.chapterTitle,
          assignedChapterId: slot.chapterId,
          chapterBlueprint: blueprint,
          pdfPageOffset: slot.pdfPageOffset,
          source: slot.file,
          maxPages: maxPagesPerPdf,
          enableOcrFallback,
          chapters,
          units: allUnits,
          lessons: allLessons,
          textbookTitle: title,
          onProgress: ({ message }) => setProgressText(message),
        });

        updatedSlots.push({
          ...slot,
          fileHashSha256: indexed.fileHashSha256,
          totalPdfPages: indexed.totalPdfPages,
          detectedSuggestedOffset: indexed.suggestedOffset,
          pages: indexed.pages,
        });
      }

      setSlots(updatedSlots);
      const nextReport = recomputeReport(updatedSlots);

      setProgressText('فحص منع التكرار المسبق مع قاعدة البيانات قبل أي عملية كتابة...');
      const editionDisplay = `الطبعة ${editionNumber} — ${hijriYear}هـ / ${publicationYear}م`;
      const dedupReport = await multiChapterImportService.verifyPreWriteDeduplication({
        targetTextbookId:
          targetMode === 'update_selected' && selectedTextbook ? selectedTextbook.id : undefined,
        bookTitle: title,
        subjectId,
        gradeId,
        editionId: editionId || undefined,
        edition: editionDisplay,
        slots: updatedSlots,
      });
      setPreWriteDedup(dedupReport);

      setProgressText('');
      setFeedback({
        type:
          nextReport.blockingErrors.length > 0 || !dedupReport.canProceedSafely
            ? 'error'
            : 'success',
        text: `اكتمل فحص المعاينة ومنع التكرار المسبق (Dry-Run) دون كتابة في Firestore: ${nextReport.stats.totalPdfPages} صفحة مفحوصة، ${dedupReport.newPagesCount} جديدة / ${dedupReport.existingPagesCount} موجودة مسبقاً.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'حدث خطأ أثناء تحليل ملفات PDF.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDownloadReportJson = () => {
    if (!report) return;
    const payload = {
      bookMetadata: {
        title,
        countryId: 'iq',
        systemId: 'iq-public',
        stageId,
        gradeId,
        branchId,
        subjectId,
        editionId: editionId || undefined,
        editionNumber,
        publicationYear,
        hijriYear,
        publisher,
        language,
        expectedChaptersCount,
      },
      report,
      chaptersPreview: slots.map((s) => ({
        chapterOrder: s.chapterOrder,
        chapterId: s.chapterId,
        chapterTitle: s.chapterTitle,
        fileName: s.fileName,
        fileHashSha256: s.fileHashSha256,
        totalPdfPages: s.totalPdfPages,
        pdfPageOffset: s.pdfPageOffset,
        suggestedOffset: s.detectedSuggestedOffset,
        pagesCount: s.pages.length,
        pagesSample: s.pages.slice(0, 5),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pre_import_report_${gradeId}_${editionNumber || 'ed'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommitMultiChapterDraft = async () => {
    if (!confirmDraftSave) {
      setFeedback({ type: 'error', text: 'يرجى تأكيد خيار الموافقة على الحفظ كمسودة/مراجعة أولاً.' });
      return;
    }
    const currentReport = recomputeReport(slots);
    if (!currentReport.canCommitDraft) {
      setFeedback({
        type: 'error',
        text: 'لا يمكن الحفظ لوجود أخطاء مانعة أو لعدم إرفاق ملفات PDF مفحوصة.',
      });
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsSaving(true);
    setChapterUploadProgress(null);
    setFeedback(null);
    try {
      const matchedGrade = grades.find((g) => g.id === gradeId);
      const matchedSubject = subjects.find((s) => s.id === subjectId);

      const result = await multiChapterImportService.commitMultiChapterImport({
        targetTextbookId:
          targetMode === 'update_selected' && selectedTextbook ? selectedTextbook.id : undefined,
        title,
        publisher,
        editionId: editionId || undefined,
        editionNumber,
        publicationYear: Number(publicationYear) || 2025,
        hijriYear: String(hijriYear || '1447'),
        language,
        expectedChaptersCount,
        countryId: 'iq',
        systemId: 'iq-public',
        stageId,
        gradeId,
        gradeLabel: matchedGrade?.nameAr || IRAQI_G12_SCI_MATH_ED13_PRESET.gradeLabel,
        branchId,
        subjectId,
        subjectLabel: matchedSubject?.nameAr || IRAQI_G12_SCI_MATH_ED13_PRESET.subjectLabel,
        status: draftStatus,
        duplicatePolicy,
        slots,
        onUploadProgress: setChapterUploadProgress,
        signal: controller.signal,
      });

      setPreWriteDedup(result.preWriteReport);
      await onImportSaved(result.textbookId);
      setFeedback({
        type: 'success',
        text: `تم حفظ الكتاب (${title}): ${result.savedPagesCount} صفحة محفوظة، ${result.skippedDuplicatePagesCount} صفحة مكررة متخطاة، بحالة "${draftStatus}" دون نشر للطلاب.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text:
          err?.name === 'AbortError' || controller.signal.aborted
            ? 'تم إلغاء رفع ملفات الفصول بناءً على طلبك.'
            : err?.message || 'فشل حفظ بيانات الكتاب متعدد الفصول.',
      });
    } finally {
      uploadAbortRef.current = null;
      setChapterUploadProgress(null);
      setIsSaving(false);
    }
  };

  const allPreviewPages = slots
    .flatMap((s) => s.pages)
    .filter(
      (p) =>
        activePreviewChapterOrder === 0 || p.chapterOrder === activePreviewChapterOrder
    );

  return (
    <div className="space-y-6">
      {/* Header & Approved Preset Button */}
      <div className="bg-white border border-indigo-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold mb-1">
              <Layers className="w-3.5 h-3.5" />
              مستورد الكتاب متعدد الفصول (PDF مستقل لكل فصل + فحص Dry-Run)
            </div>
            <h3 className="text-lg font-black text-slate-900 font-cairo">
              ربط كتاب واحد بـ {expectedChaptersCount} ملفات PDF مستقلة للفصول
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              يتحقق من تتابع الفصول، يمنع تكرار الملفات عبر بصمة SHA-256، يفحص ترقيم كل PDF وإزاحته بشكل مستقل، ويولّد تقرير أخطاء وتحذيرات قبل الحفظ.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleLoadApprovedPreset}
            className="border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 font-bold text-xs gap-2"
          >
            <Sparkles className="w-4 h-4 text-indigo-600" />
            تعبئة بيانات سادس علمي رياضيات ط13 (1447هـ / 2025م)
          </Button>
        </div>

        {feedback && (
          <div
            className={cn(
              'p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2',
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            )}
          >
            {feedback.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Book Target Mode & Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">وضع السجل:</label>
            <select
              aria-label="وضع سجل الكتاب"
              value={targetMode}
              onChange={(e) => setTargetMode(e.target.value as 'create_new' | 'update_selected')}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50 font-bold"
            >
              <option value="create_new">إنشاء سجل كتاب جديد</option>
              {selectedTextbook && (
                <option value="update_selected">
                  تحديث الكتاب المحدد ({selectedTextbook.title})
                </option>
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">اسم الكتاب المنهجي:</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">الجهة الناشرة:</label>
            <Input value={publisher} onChange={(e) => setPublisher(e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">رقم الطبعة:</label>
            <Input value={editionNumber} onChange={(e) => setEditionNumber(e.target.value)} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">السنة الميلادية:</label>
            <Input
              type="number"
              value={publicationYear}
              onChange={(e) => setPublicationYear(Number(e.target.value))}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">السنة الهجرية:</label>
            <Input value={hijriYear} onChange={(e) => setHijriYear(e.target.value)} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">اللغة:</label>
            <select
              aria-label="لغة الكتاب"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              <option value="ar">العربية (Arabic)</option>
              <option value="en">الإنجليزية (English)</option>
              <option value="ku">الكردية (Kurdish)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">عدد الفصول المتوقع:</label>
            <Input
              type="number"
              min={1}
              max={12}
              value={expectedChaptersCount}
              onChange={(e) => setExpectedChaptersCount(Number(e.target.value))}
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">معرّف الطبعة:</label>
            <select
              aria-label="الطبعة المسجلة"
              value={editionId}
              onChange={(e) => setEditionId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              <option value="">جديد / غير محدد</option>
              {bookEditions.map((ed) => (
                <option key={ed.id} value={ed.id}>
                  {ed.title} ({ed.academicYear})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">المرحلة:</label>
            <select
              aria-label="المرحلة"
              value={stageId}
              onChange={(e) => setStageId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              {stages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">الصف:</label>
            <select
              aria-label="الصف"
              value={gradeId}
              onChange={(e) => setGradeId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              {grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">الفرع:</label>
            <select
              aria-label="الفرع"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              {branches.map((br) => (
                <option key={br.id} value={br.id}>
                  {br.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">المادة:</label>
            <select
              aria-label="المادة"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
            >
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nameAr}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 6 Independent Chapter PDF Slots */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h4 className="font-bold text-sm text-slate-900 font-cairo flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              ملفات PDF المستقلة للفصول (1 إلى {expectedChaptersCount}) — لكل فصل إزاحة ترقيم مستقلة
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              لا تفترض أن جميع الفصول تبدأ بنفس الإزاحة: يمكن لكل فصل تحديد فارق الترقيم الخاص به أو ترك المحلل يقترح الإزاحة من الهامش المطبوع.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Button
              type="button"
              size="sm"
              onClick={() => setDrivePickerState({ isOpen: true, mode: 'multiple' })}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs gap-1.5"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>استيراد الفصول من Google Drive</span>
            </Button>
            <label className="flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={enableOcrFallback}
                onChange={(e) => setEnableOcrFallback(e.target.checked)}
              />
              تفعيل OCR التلقائي للصفحات المصوّرة/المشفّرة
            </label>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600 font-semibold">حد الصفحات/فصل (0=الكل):</span>
              <Input
                type="number"
                min={0}
                max={200}
                value={maxPagesPerPdf}
                onChange={(e) => setMaxPagesPerPdf(Number(e.target.value))}
                className="w-20 h-8 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {slots.map((slot, idx) => {
            const chapterExists = chapters.some((c) => c.id === slot.chapterId);
            return (
              <div
                key={slot.id}
                className={cn(
                  'p-4 rounded-xl border text-xs space-y-3 transition-colors',
                  slot.file
                    ? 'border-indigo-200 bg-indigo-50/20'
                    : 'border-slate-200 bg-slate-50/50'
                )}
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                  {/* Order + Title */}
                  <div className="lg:col-span-4 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold text-[11px]">
                        فصل {slot.chapterOrder}
                      </span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-[10px] font-bold',
                          chapterExists
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        )}
                      >
                        {chapterExists
                          ? 'موجود في Firestore'
                          : 'مفقود في Firestore (يلزم اعتماد)'}
                      </span>
                    </div>
                    <Input
                      value={slot.chapterTitle}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSlots((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, chapterTitle: val } : s))
                        );
                      }}
                      className="h-8 text-xs font-bold"
                    />
                  </div>

                  {/* Firestore chapterId link */}
                  <div className="lg:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      ربط الفصل في Firestore:
                    </label>
                    <select
                      aria-label={`ربط الفصل ${slot.chapterOrder}`}
                      value={slot.chapterId}
                      onChange={(e) => {
                        const val = e.target.value;
                        const updated = slots.map((s, i) =>
                          i === idx ? { ...s, chapterId: val } : s
                        );
                        setSlots(updated);
                        if (report) recomputeReport(updated);
                      }}
                      className="w-full border border-slate-200 rounded-lg p-1.5 bg-white text-[11px]"
                    >
                      {!chapterExists && slot.chapterId && (
                        <option value={slot.chapterId}>
                          {slot.chapterId} (مقترح — غير منشأ بعد)
                        </option>
                      )}
                      {chapters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Independent PDF File Picker */}
                  <div className="lg:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      ملف PDF المستقل للفصل {slot.chapterOrder} (حتى 1 جيجابايت):
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) =>
                          handleChapterFileSelected(idx, e.target.files?.[0] || null)
                        }
                        className="w-full text-[11px] border border-slate-200 rounded-lg p-1.5 bg-white file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDrivePickerState({
                            isOpen: true,
                            mode: 'single',
                            targetSlotIndex: idx,
                          })
                        }
                        className="shrink-0 h-8 px-2 text-[11px] gap-1 border-blue-200 text-blue-700 hover:bg-blue-50"
                        title="اختيار ملف PDF من Google Drive"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>Drive</span>
                      </Button>
                      {slot.file && (
                        <button
                          type="button"
                          onClick={() => handleChapterFileSelected(idx, null)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                          title="إزالة الملف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {slot.fileHashSha256 && (
                      <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 font-mono tabular-nums">
                        <Hash className="w-3 h-3 text-indigo-500" />
                        <span>SHA-256: {slot.fileHashSha256.slice(0, 14)}...</span>
                        <span>• {formatFileSizeAr(slot.fileSize || 0)}</span>
                        {slot.totalPdfPages > 0 && <span>• {slot.totalPdfPages} ص</span>}
                      </div>
                    )}
                  </div>

                  {/* Independent Per-Chapter Offset */}
                  <div className="lg:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      إزاحة الترقيم (Offset):
                    </label>
                    <Input
                      type="number"
                      value={slot.pdfPageOffset}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        const updated = slots.map((s, i) =>
                          i === idx ? { ...s, pdfPageOffset: val } : s
                        );
                        setSlots(updated);
                        if (report) recomputeReport(updated);
                      }}
                      className="h-8 text-xs font-mono"
                    />
                    {slot.detectedSuggestedOffset !== null &&
                      slot.detectedSuggestedOffset !== undefined &&
                      slot.detectedSuggestedOffset !== slot.pdfPageOffset && (
                        <button
                          type="button"
                          onClick={() =>
                            handleApplySuggestedOffset(
                              slot.chapterOrder,
                              slot.detectedSuggestedOffset!
                            )
                          }
                          className="mt-1 text-[10px] text-amber-800 bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded font-bold flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          اعتماد المقترحة ({slot.detectedSuggestedOffset > 0 ? '+' : ''}
                          {slot.detectedSuggestedOffset})
                        </button>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={handleRunDryRunAnalysis}
              disabled={isAnalyzing}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl gap-2"
            >
              {isAnalyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ScanText className="w-4 h-4" />
              )}
              <span>فحص ومعاينة الفصول الـ 6 بدون حفظ (Dry-Run)</span>
            </Button>

            {report && (
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadReportJson}
                className="text-xs font-bold gap-1.5 border-slate-300"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل تقرير المعاينة JSON
              </Button>
            )}
          </div>

          {progressText && (
            <span className="text-xs font-bold text-indigo-700">{progressText}</span>
          )}
        </div>
      </div>

      {/* Pre-Import Validation Report & Page Preview */}
      {report && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h4 className="font-black text-base text-slate-900 font-cairo flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-600" />
                تقرير فحص ما قبل الاستيراد (Pre-Import Dry-Run Report)
              </h4>
              <p className="text-[11px] text-slate-500">
                تاريخ الفحص: {new Date(report.generatedAt).toLocaleString('ar-IQ')}
              </p>
            </div>
            <span
              className={cn(
                'px-3 py-1 rounded-full text-xs font-black',
                report.blockingErrors.length > 0
                  ? 'bg-rose-100 text-rose-800'
                  : report.warnings.length > 0
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-emerald-100 text-emerald-800'
              )}
            >
              {report.blockingErrors.length > 0
                ? `يوجد ${report.blockingErrors.length} أخطاء مانعة للحفظ`
                : report.warnings.length > 0
                ? `جاهز مع ${report.warnings.length} تنبيه للمراجعة`
                : 'جاهز تماماً دون أي ملاحظات'}
            </span>
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">الفصول المرفقة</div>
              <div className="text-lg font-black text-slate-900">
                {report.stats.attachedChaptersCount} / {report.stats.expectedChaptersCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">إجمالي الصفحات</div>
              <div className="text-lg font-black text-slate-900">
                {report.stats.totalPdfPages}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-emerald-700">نص مباشر / OCR</div>
              <div className="text-lg font-black text-emerald-900">
                {report.stats.textPagesCount} / {report.stats.ocrPagesCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
              <div className="text-indigo-700">معادلات مستخرجة</div>
              <div className="text-lg font-black text-indigo-900">
                {report.stats.formulasCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <div className="text-blue-700">مربوطة بدروس</div>
              <div className="text-lg font-black text-blue-900">
                {report.stats.linkedLessonsCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-amber-800">تداخل/تعارض ترقيم</div>
              <div className="text-lg font-black text-amber-950">
                {report.stats.printedPageOverlapCount + report.stats.offsetConflictChaptersCount}
              </div>
            </div>
          </div>

          {/* Blocking Errors & Warnings */}
          {(report.blockingErrors.length > 0 || report.warnings.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {report.blockingErrors.length > 0 && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5">
                  <div className="font-black text-rose-900 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-rose-600" />
                    أخطاء مانعة ({report.blockingErrors.length})
                  </div>
                  <ul className="space-y-1 text-rose-800 list-disc pr-4">
                    {report.blockingErrors.map((err, i) => (
                      <li key={i}>
                        <span className="font-bold">{err.message}</span>
                        {err.detail && <span className="block text-[10px]">{err.detail}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {report.warnings.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                  <div className="font-black text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    تحذيرات وملاحظات التدقيق ({report.warnings.length})
                  </div>
                  <ul className="space-y-1 text-amber-900 list-disc pr-4 max-h-44 overflow-y-auto">
                    {report.warnings.map((w, i) => (
                      <li key={i}>
                        <span className="font-semibold">{w.message}</span>
                        {w.detail && <span className="block text-[10px] opacity-80">{w.detail}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Per-Chapter Matrix */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-2.5">الفصل</th>
                  <th className="p-2.5">ملف PDF / البصمة</th>
                  <th className="p-2.5">صفحات PDF</th>
                  <th className="p-2.5">الإزاحة (الحالية / المقترحة)</th>
                  <th className="p-2.5">النطاق المطبوع</th>
                  <th className="p-2.5">نص / OCR / تعذّر</th>
                  <th className="p-2.5">معادلات / دروس</th>
                  <th className="p-2.5">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.chapterSummaries.map((cs) => (
                  <tr key={cs.chapterOrder} className="hover:bg-slate-50/70">
                    <td className="p-2.5 font-bold text-slate-900">
                      {cs.chapterOrder}. {cs.chapterTitle}
                      {!cs.chapterExistsInFirestore && (
                        <span className="block text-[10px] text-amber-700">
                          غير موجود في Firestore
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-[11px] text-slate-600">
                      {cs.fileName || '—'}
                      {cs.fileHashShort && (
                        <span className="block text-[10px] text-slate-400">
                          {cs.fileHashShort}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono">{cs.totalPdfPages || 0}</td>
                    <td className="p-2.5 font-mono">
                      {cs.pdfPageOffset}
                      {cs.suggestedOffset !== null && ` / (${cs.suggestedOffset})`}
                    </td>
                    <td className="p-2.5 font-mono">
                      {cs.printedPageStart && cs.printedPageEnd
                        ? `${cs.printedPageStart} - ${cs.printedPageEnd}`
                        : '—'}
                    </td>
                    <td className="p-2.5 font-mono">
                      {cs.textPagesCount} / {cs.ocrPagesCount} / {cs.unreadablePagesCount}
                    </td>
                    <td className="p-2.5 font-mono">
                      {cs.formulasCount} / {cs.linkedLessonsCount}
                    </td>
                    <td className="p-2.5">
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-[10px] font-bold',
                          cs.status === 'ready'
                            ? 'bg-emerald-100 text-emerald-800'
                            : cs.status === 'warning'
                            ? 'bg-amber-100 text-amber-800'
                            : cs.status === 'error'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {cs.status === 'ready'
                          ? 'سليم'
                          : cs.status === 'warning'
                          ? 'تحذير'
                          : cs.status === 'error'
                          ? 'خطأ'
                          : 'بدون PDF'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Preview Extracted Pages Inspector */}
          {allPreviewPages.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="font-bold text-xs text-slate-800">
                  معاينة الصفحات المستخرجة ({allPreviewPages.length})
                </h5>
                <div className="flex flex-wrap gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setActivePreviewChapterOrder(0)}
                    className={cn(
                      'px-2 py-1 rounded-lg border font-bold',
                      activePreviewChapterOrder === 0
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200'
                    )}
                  >
                    كل الفصول
                  </button>
                  {slots
                    .filter((s) => s.pages.length > 0)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActivePreviewChapterOrder(s.chapterOrder)}
                        className={cn(
                          'px-2 py-1 rounded-lg border font-bold',
                          activePreviewChapterOrder === s.chapterOrder
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        )}
                      >
                        فصل {s.chapterOrder} ({s.pages.length})
                      </button>
                    ))}
                </div>
              </div>

              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {allPreviewPages.slice(0, 50).map((pg) => (
                  <div
                    key={`${pg.chapterSourceId}_${pg.pdfPageNumber}`}
                    className={cn(
                      'p-3 rounded-xl border text-xs space-y-1.5',
                      pg.offsetMismatch || pg.method === 'unreadable'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-slate-50/70 border-slate-200'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold bg-slate-900 text-white px-2 py-0.5 rounded font-mono text-[10px]">
                          ف{pg.chapterOrder} • PDF {pg.pdfPageNumber} • مطبوعة {pg.printedPageNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                          {pg.printedPageNumberSource === 'detected'
                            ? `مكتشفة (${pg.detectedPrintedPageNumber})`
                            : 'بالإزاحة'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-[10px]">
                          {pg.method === 'text' ? 'نص مباشر' : pg.method === 'ocr' ? 'OCR' : 'غير مقروءة'}
                        </span>
                        {pg.extractedFormulas.length > 0 && (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                            {pg.extractedFormulas.length} معادلات
                          </span>
                        )}
                        {pg.unitId && (
                          <span className="px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 font-bold text-[10px]">
                            وحدة: {allUnits.find((u) => u.id === pg.unitId)?.title || pg.unitId}
                          </span>
                        )}
                        {pg.lessonId && (
                          <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 font-bold text-[10px]">
                            درس: {allLessons.find((l) => l.id === pg.lessonId)?.title || pg.lessonId}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {pg.linkReason}
                      </span>
                    </div>
                    <div className="font-bold text-slate-800">{pg.heading}</div>
                    <p className="text-[11px] text-slate-600 line-clamp-2">
                      {pg.extractedText || pg.warningMessage || 'بدون نص مستخرج'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pre-Write Deduplication Summary */}
          {preWriteDedup && (
            <div
              className={cn(
                'p-4 rounded-xl border text-xs space-y-2',
                preWriteDedup.canProceedSafely
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span>تقرير فحص منع التكرار المسبق قبل الكتابة (Pre-Write Deduplication Guard)</span>
                <span className="font-mono text-[11px]">
                  جديدة: {preWriteDedup.newPagesCount} · موجودة: {preWriteDedup.existingPagesCount}
                </span>
              </div>
              <p>{preWriteDedup.summaryText}</p>
            </div>
          )}

          {/* Guarded Save Gate */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            {isSaving && chapterUploadProgress && (
              <UploadProgressCard
                fileName={`الفصل ${chapterUploadProgress.chapterOrder}: ${chapterUploadProgress.progress.fileName}`}
                uploadedBytes={chapterUploadProgress.progress.uploadedBytes}
                totalBytes={chapterUploadProgress.progress.totalBytes}
                percent={chapterUploadProgress.progress.percent}
                speedBytesPerSec={chapterUploadProgress.progress.speedBytesPerSec}
                etaSeconds={chapterUploadProgress.progress.etaSeconds}
                currentChunk={chapterUploadProgress.progress.currentChunk}
                totalChunks={chapterUploadProgress.progress.totalChunks}
                fileIndex={chapterUploadProgress.fileIndex}
                totalFiles={chapterUploadProgress.totalFiles}
                stageTone={
                  chapterUploadProgress.progress.phase === 'completed'
                    ? 'completed'
                    : 'uploading'
                }
                stageText={
                  chapterUploadProgress.progress.stageLabel ||
                  `جاري رفع ملف الفصل ${chapterUploadProgress.chapterOrder}...`
                }
                onCancel={() => uploadAbortRef.current?.abort()}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmDraftSave}
                  onChange={(e) => setConfirmDraftSave(e.target.checked)}
                />
                <span>
                  أوافق على حفظ الكتاب والفصول والصفحات المفحوصة في Firestore كمسودة/مراجعة (لن يُنشر للطلاب تلقائياً)
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="سياسة التكرار"
                  value={duplicatePolicy}
                  onChange={(e) => setDuplicatePolicy(e.target.value as DuplicateWritePolicy)}
                  className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-bold text-xs"
                >
                  <option value="skip">تخطي الصفحات المكررة (Skip)</option>
                  <option value="update">تحديث الصفحات الموجودة (Upsert)</option>
                  <option value="block">منع الحفظ عند وجود تكرار (Block)</option>
                </select>

                <select
                  aria-label="حالة الحفظ"
                  value={draftStatus}
                  onChange={(e) => setDraftStatus(e.target.value as 'draft' | 'review')}
                  className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-bold text-xs"
                >
                  <option value="draft">حفظ كمسودة (Draft)</option>
                  <option value="review">إرسال للمراجعة (Review)</option>
                </select>

                <Button
                  type="button"
                  disabled={!report.canCommitDraft || !confirmDraftSave || isSaving}
                  onClick={handleCommitMultiChapterDraft}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-2 px-4 py-2 rounded-xl"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Database className="w-4 h-4" />
                  )}
                  حفظ في قاعدة البيانات ({draftStatus})
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <GoogleDrivePickerModal
        isOpen={drivePickerState.isOpen}
        onClose={() => setDrivePickerState((prev) => ({ ...prev, isOpen: false }))}
        mode={drivePickerState.mode}
        title={
          drivePickerState.mode === 'single' && typeof drivePickerState.targetSlotIndex === 'number'
            ? `اختيار ملف PDF للفصل ${slots[drivePickerState.targetSlotIndex]?.chapterOrder} من Google Drive`
            : 'استيراد ملفات الفصول من Google Drive'
        }
        subtitle={
          drivePickerState.mode === 'single'
            ? 'اختر ملف PDF الخاص بهذا الفصل ليتم فحصه واستخراجه.'
            : 'حدد ملفات الفصول من مجلد المنهج وسيتم توزيعها تلقائياً على الفصول حسب الاسم أو الترتيب.'
        }
        onFilesImported={handleDriveFilesImported}
      />
    </div>
  );
}
