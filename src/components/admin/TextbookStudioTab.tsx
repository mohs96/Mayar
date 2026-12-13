import React, { useState, useEffect, useRef } from 'react';
import { pdfjsLib, PDFJS_CMAP_URL } from '../../lib/pdfjsSetup';
import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import { textbookService } from '../../services/textbookService';
import { curriculumService } from '../../services/curriculumService';
import { hierarchyService } from '../../services/hierarchyService';
import { aiLearningService } from '../../services/aiLearningService';
import { storageService } from '../../services/storageService';
import {
  ChunkedUploadProgress,
  MAX_LARGE_UPLOAD_BYTES,
  formatFileSizeAr,
} from '../../services/chunkedUploadService';
import { auth } from '../../firebase/config';
import { renderPdfPageToOptimizedImage } from '../../lib/pdfPageRenderer';
import { MultiChapterImporter } from './MultiChapterImporter';
import {
  Textbook,
  TextbookPage,
  Chapter,
  Unit,
  Lesson,
  TextbookPageAiLinking,
  EducationalStage,
  GradeLevel,
  AcademicBranch,
  Subject,
  CurriculumBookEdition,
  ContentWorkflowStatus,
  TextbookPageExtractionStatus
} from '../../types';
import {
  BookOpen,
  Plus,
  FileText,
  Save,
  Loader2,
  CheckCircle,
  Trash2,
  Eye,
  Sparkles,
  Upload,
  FileUp,
  ScanText,
  AlertTriangle,
  Database,
  Layers,
  HardDrive
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';
import { UploadProgressCard } from '../ui/UploadProgressCard';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';

interface ExtractedPdfPageDraft {
  pdfPageNumber: number;
  printedPageNumber: number;
  method: 'text' | 'ocr' | 'unreadable';
  extractedText: string;
  heading: string;
  summary: string;
  chapterId: string;
  lessonId: string;
  warningMessage?: string;
  selectedForSave: boolean;
}

export function TextbookStudioTab() {
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);
  const [selectedTextbook, setSelectedTextbook] = useState<Textbook | null>(null);
  const [pages, setPages] = useState<TextbookPage[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [allUnits, setAllUnits] = useState<Unit[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [studioMode, setStudioMode] = useState<'standard' | 'multi_chapter'>('multi_chapter');

  // Iraqi Hierarchy Metadata
  const [stages, setStages] = useState<EducationalStage[]>([]);
  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [branches, setBranches] = useState<AcademicBranch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [bookEditions, setBookEditions] = useState<CurriculumBookEdition[]>([]);

  // New Textbook Form
  const [newTitle, setNewTitle] = useState('كتاب الرياضيات - السادس العلمي');
  const [newStageId, setNewStageId] = useState('iq-stage-preparatory');
  const [newGradeId, setNewGradeId] = useState('iq-grade-12');
  const [newBranchId, setNewBranchId] = useState('iq-branch-scientific');
  const [newSubjectId, setNewSubjectId] = useState('iq-g12-sci-math');
  const [newSubjectName, setNewSubjectName] = useState('الرياضيات (السادس العلمي)');
  const [newGradeName, setNewGradeName] = useState('السادس الإعدادي (البكالوريا الوزارية)');
  const [newEditionId, setNewEditionId] = useState('');
  const [newStatus, setNewStatus] = useState<ContentWorkflowStatus>('draft');
  const [edition, setEdition] = useState('طبعة 2024 - 2025 (المعتمدة)');
  const [totalPages, setTotalPages] = useState(120);
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfPageOffset, setPdfPageOffset] = useState<number>(0);
  const [isCreatingTextbook, setIsCreatingTextbook] = useState(false);

  // Edit Selected Textbook Form
  const [editTitle, setEditTitle] = useState('');
  const [editEdition, setEditEdition] = useState('');
  const [editEditionId, setEditEditionId] = useState('');
  const [editStatus, setEditStatus] = useState<ContentWorkflowStatus>('draft');
  const [editTotalPages, setEditTotalPages] = useState(120);
  const [editPdfUrl, setEditPdfUrl] = useState('');
  const [editPdfPageOffset, setEditPdfPageOffset] = useState<number>(0);
  const [editStageId, setEditStageId] = useState('iq-stage-preparatory');
  const [editGradeId, setEditGradeId] = useState('iq-grade-12');
  const [editBranchId, setEditBranchId] = useState('iq-branch-scientific');
  const [editSubjectId, setEditSubjectId] = useState('iq-g12-sci-math');
  const [isSavingBookSettings, setIsSavingBookSettings] = useState(false);

  // PDF Upload + Auto Extraction / OCR Pipeline State
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [pdfUploadProgress, setPdfUploadProgress] = useState<ChunkedUploadProgress | null>(null);
  const [maxPagesToExtract, setMaxPagesToExtract] = useState<number>(15);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [extractionProgress, setExtractionProgress] = useState<{
    current: number;
    total: number;
    textCount: number;
    ocrCount: number;
    statusText: string;
  } | null>(null);
  const [extractedDrafts, setExtractedDrafts] = useState<ExtractedPdfPageDraft[]>([]);
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  // Manual New Page Form (explicit dual numbering + extraction status)
  const [pdfPageNumberInput, setPdfPageNumberInput] = useState(1);
  const [pageNumber, setPageNumber] = useState(1); // printedPageNumber
  const [pageStatus, setPageStatus] = useState<ContentWorkflowStatus>('published');
  const [pageExtractionStatus, setPageExtractionStatus] = useState<TextbookPageExtractionStatus>('indexed');
  const [pageFailureReason, setPageFailureReason] = useState('');
  const [pagesFilter, setPagesFilter] = useState<'all' | 'indexed' | 'needs_ocr' | 'failed'>('all');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [summary, setSummary] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [isSavingPage, setIsSavingPage] = useState(false);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [aiLinkingResult, setAiLinkingResult] = useState<TextbookPageAiLinking | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setIsLoading(true);
    try {
      const [tbList, chList, stgList, grdList, brList, subList, edList] = await Promise.all([
        textbookService.getTextbooks({ includeUnpublished: true }),
        curriculumService.getChapters(true),
        hierarchyService.getStages('iq', 'iq-public'),
        hierarchyService.getGrades(undefined, 'iq'),
        hierarchyService.getBranches('iq'),
        hierarchyService.getSubjects({ countryId: 'iq' }),
        hierarchyService.getBookEditions(undefined, { includeUnpublished: true })
      ]);

      setTextbooks(tbList);
      setChapters(chList);
      setStages(stgList);
      setGrades(grdList);
      setBranches(brList);
      setSubjects(subList);
      setBookEditions(edList);

      if (tbList.length > 0) {
        const first = tbList[0];
        syncSelectedBookFields(first);
        const pList = await textbookService.getTextbookPages(first.id, { includeUnpublished: true });
        setPages(pList);
      }

      if (chList.length > 0) {
        setSelectedChapterId(chList[0].id);
        const [unitLists, lessonLists] = await Promise.all([
          Promise.all(
            chList.map(ch => curriculumService.getUnits(ch.id, true).catch(() => [] as Unit[]))
          ),
          Promise.all(
            chList.map(ch => curriculumService.getLessonsByChapter(ch.id, true).catch(() => [] as Lesson[]))
          ),
        ]);
        setAllUnits(unitLists.flat());
        const combinedLessons = lessonLists.flat();
        setAllLessons(combinedLessons);
        const firstLessons = lessonLists[0] || [];
        setLessons(firstLessons);
        if (firstLessons.length > 0) setSelectedLessonId(firstLessons[0].id);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }

  function syncSelectedBookFields(tb: Textbook) {
    setSelectedTextbook(tb);
    setEditTitle(tb.title);
    setEditEdition(tb.edition || '');
    setEditEditionId(tb.editionId || '');
    setEditStatus((tb.status as ContentWorkflowStatus) || 'draft');
    setEditTotalPages(tb.totalPages || 120);
    setEditPdfUrl(tb.pdfUrl || '');
    setEditPdfPageOffset(tb.pdfPageOffset || 0);
    setEditStageId(tb.stageId || 'iq-stage-preparatory');
    setEditGradeId(tb.gradeId || 'iq-grade-12');
    setEditBranchId(tb.branchId || 'iq-branch-scientific');
    setEditSubjectId(tb.subjectId || 'iq-g12-sci-math');
  }

  const handleSelectTextbook = async (tb: Textbook) => {
    syncSelectedBookFields(tb);
    setExtractedDrafts([]);
    setExtractionProgress(null);
    setErrorMessage(null);
    try {
      const pList = await textbookService.getTextbookPages(tb.id, { includeUnpublished: true });
      setPages(pList);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveBookSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTextbook) return;
    setIsSavingBookSettings(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const matchedGrade = grades.find(g => g.id === editGradeId);
      const matchedSubject = subjects.find(s => s.id === editSubjectId);
      await textbookService.updateTextbook(selectedTextbook.id, {
        title: editTitle,
        edition: editEdition,
        editionId: editEditionId || undefined,
        status: editStatus,
        totalPages: editTotalPages,
        pdfUrl: editPdfUrl.trim(),
        pdfPageOffset: editPdfPageOffset,
        countryId: 'iq',
        systemId: 'iq-public',
        stageId: editStageId,
        gradeId: editGradeId,
        branchId: editBranchId,
        subjectId: editSubjectId,
        grade: matchedGrade?.nameAr || selectedTextbook.grade || 'السادس العلمي',
        subject: matchedSubject?.nameAr || selectedTextbook.subject || 'الرياضيات'
      });

      const updatedTb: Textbook = {
        ...selectedTextbook,
        title: editTitle,
        edition: editEdition,
        editionId: editEditionId || undefined,
        status: editStatus,
        totalPages: editTotalPages,
        pdfUrl: editPdfUrl,
        pdfPageOffset: editPdfPageOffset,
        stageId: editStageId,
        gradeId: editGradeId,
        branchId: editBranchId,
        subjectId: editSubjectId,
        grade: matchedGrade?.nameAr || selectedTextbook.grade,
        subject: matchedSubject?.nameAr || selectedTextbook.subject
      };

      setSelectedTextbook(updatedTb);
      setTextbooks(prev => prev.map(t => t.id === updatedTb.id ? updatedTb : t));
      setStatusMessage('تم تحديث إعدادات الكتاب المنهجي وحالته وربطه بالتسلسل العراقي بنجاح!');
    } catch (err: any) {
      setErrorMessage(err.message || 'تعذر تحديث إعدادات الكتاب');
    } finally {
      setIsSavingBookSettings(false);
    }
  };

  const handleChapterChange = async (chId: string) => {
    setSelectedChapterId(chId);
    try {
      const lList = await curriculumService.getLessonsByChapter(chId, true);
      setLessons(lList);
      if (lList.length > 0) setSelectedLessonId(lList[0].id);
      else setSelectedLessonId('');
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateTextbook = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingTextbook(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const matchedGrade = grades.find(g => g.id === newGradeId);
      const matchedSubject = subjects.find(s => s.id === newSubjectId);
      const newId = await textbookService.createTextbook({
        title: newTitle,
        subject: matchedSubject?.nameAr || newSubjectName,
        grade: matchedGrade?.nameAr || newGradeName,
        countryId: 'iq',
        systemId: 'iq-public',
        stageId: newStageId,
        gradeId: newGradeId,
        branchId: newBranchId,
        subjectId: newSubjectId,
        editionId: newEditionId || undefined,
        edition,
        totalPages,
        pdfUrl: pdfUrl.trim(),
        pdfPageOffset: pdfPageOffset || 0,
        status: newStatus
      });
      setStatusMessage('تم تسجيل الكتاب المنهجي وربطه بالمنهج العراقي بنجاح!');
      const updated = await textbookService.getTextbooks({ includeUnpublished: true });
      setTextbooks(updated);
      const created = updated.find(b => b.id === newId);
      if (created) {
        syncSelectedBookFields(created);
        setPages([]);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'تعذر إضافة الكتاب');
    } finally {
      setIsCreatingTextbook(false);
    }
  };

  const handlePdfFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (file && file.size > MAX_LARGE_UPLOAD_BYTES) {
      setErrorMessage(
        `حجم الكتاب "${file.name}" (${formatFileSizeAr(file.size)}) يتجاوز الحد الأقصى المسموح به (1 جيجابايت).`
      );
      setSelectedPdfFile(null);
      e.currentTarget.value = '';
      return;
    }
    setSelectedPdfFile(file);
    setErrorMessage(null);
    if (file) {
      setStatusMessage(
        `تم اختيار الملف "${file.name}" (${formatFileSizeAr(file.size)}). اضغط استخراج الصفحات لبدء الرفع الآمن والفهرسة.`
      );
    }
  };

  const handleExtractPdfAndOcr = async () => {
    if (!selectedTextbook) {
      setErrorMessage('يرجى اختيار كتاب أو تسجيله أولاً.');
      return;
    }

    if (!selectedPdfFile && !editPdfUrl.trim()) {
      setErrorMessage('يرجى اختيار ملف PDF من جهازك أو إدخال رابط PDF صالح أولاً.');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setIsExtractingPdf(true);
    setStatusMessage(null);
    setErrorMessage(null);
    setPdfUploadProgress(null);
    setExtractedDrafts([]);

    let localObjectUrl: string | null = null;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    try {
      let resolvedPdfUrl = editPdfUrl;

      // 1. Streaming upload (Firebase Storage or 1 GB chunked server storage) when a local file is selected
      if (selectedPdfFile) {
        setExtractionProgress({
          current: 0,
          total: 1,
          textCount: 0,
          ocrCount: 0,
          statusText: 'جاري رفع ملف الكتاب الضخم بسلاسة على أجزاء...'
        });
        try {
          const uploadRes = await storageService.uploadTextbookPdf(
            selectedPdfFile,
            selectedTextbook.id,
            {
              onProgress: setPdfUploadProgress,
              signal: controller.signal,
            }
          );
          resolvedPdfUrl = uploadRes.url;
          setEditPdfUrl(uploadRes.url);
          await textbookService.updateTextbook(selectedTextbook.id, {
            pdfUrl: uploadRes.url,
            fileUrl: uploadRes.url,
            fileName: selectedPdfFile.name,
            fileSize: selectedPdfFile.size
          });
        } catch (storageErr: any) {
          if (storageErr?.name === 'AbortError' || controller.signal.aborted) {
            throw storageErr;
          }
          console.warn('Cloud storage upload skipped; continuing direct client PDF extraction:', storageErr);
        } finally {
          setPdfUploadProgress(null);
        }
      }

      // 2. Load PDF stream via Object URL (safe for 1 GB books) or authenticated URL
      if (selectedPdfFile) {
        localObjectUrl = URL.createObjectURL(selectedPdfFile);
        loadingTask = pdfjsLib.getDocument({
          url: localObjectUrl,
          disableAutoFetch: true,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
          enableXfa: true,
        });
      } else {
        let httpHeaders: Record<string, string> | undefined;
        if (resolvedPdfUrl.startsWith('/api/') && auth.currentUser) {
          const token = await auth.currentUser.getIdToken();
          if (token) httpHeaders = { Authorization: `Bearer ${token}` };
        }
        loadingTask = pdfjsLib.getDocument({
          url: resolvedPdfUrl,
          httpHeaders,
          disableAutoFetch: true,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
          enableXfa: true,
        });
      }

      const pdfDoc = await loadingTask.promise;
      const docTotal = pdfDoc.numPages;
      setEditTotalPages(docTotal);

      const limit = Math.min(docTotal, Math.max(1, Number(maxPagesToExtract) || docTotal));
      const drafts: ExtractedPdfPageDraft[] = [];
      let textCount = 0;
      let ocrCount = 0;

      for (let pdfIdx = 1; pdfIdx <= limit; pdfIdx++) {
        setExtractionProgress({
          current: pdfIdx,
          total: limit,
          textCount,
          ocrCount,
          statusText: `جاري استخراج صفحة ${pdfIdx} من ${limit}...`
        });

        const page = await pdfDoc.getPage(pdfIdx);
        const textContent = await page.getTextContent();
        const rawText = textContent.items
          .map((item: any) => item.str || '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        const computedPrinted = pdfIdx + (Number(editPdfPageOffset) || 0);
        const printedPageNumber = computedPrinted > 0 ? computedPrinted : pdfIdx;

        if (rawText.replace(/\s+/g, '').length >= 20) {
          textCount += 1;
          const firstLine = rawText.split(/[.،\n]/)[0]?.trim().slice(0, 80) || `صفحة ${printedPageNumber}`;
          drafts.push({
            pdfPageNumber: pdfIdx,
            printedPageNumber,
            method: 'text',
            extractedText: rawText,
            heading: firstLine,
            summary: firstLine,
            chapterId: selectedChapterId || chapters[0]?.id || '',
            lessonId: selectedLessonId || '',
            selectedForSave: true
          });
        } else {
          // Image-only or scanned page -> render to canvas + send to Gemini Vision OCR
          setExtractionProgress({
            current: pdfIdx,
            total: limit,
            textCount,
            ocrCount,
            statusText: `صفحة ${pdfIdx} مصوّرة (بدون نص رقمي) — جاري تطبيق التعرف البصري OCR...`
          });

          let ocrExtracted = '';
          let ocrHeading = '';
          let ocrSummary = '';
          let warningMessage = '';
          let isLegible = false;

          try {
            const rendered = await renderPdfPageToOptimizedImage(page);
            const ocrRes = await aiLearningService.ocrTextbookPage({
              pageNumber: printedPageNumber,
              imageBase64: rendered.dataUrl,
              mimeType: rendered.mimeType,
              textbookTitle: selectedTextbook.title
            });
            isLegible = ocrRes.isLegible;
            ocrExtracted = ocrRes.extractedText || '';
            ocrHeading = ocrRes.heading || '';
            ocrSummary = ocrRes.summary || ocrRes.heading || '';
            warningMessage = ocrRes.warningMessage || '';
          } catch (ocrErr: any) {
            warningMessage = ocrErr?.message || 'تعذر تنفيذ OCR على هذه الصفحة المصورة';
          }

          if (isLegible && ocrExtracted) {
            ocrCount += 1;
            drafts.push({
              pdfPageNumber: pdfIdx,
              printedPageNumber,
              method: 'ocr',
              extractedText: ocrExtracted,
              heading: ocrHeading || `صفحة ${printedPageNumber} (OCR)`,
              summary: ocrSummary || ocrHeading || `صفحة ${printedPageNumber}`,
              chapterId: selectedChapterId || chapters[0]?.id || '',
              lessonId: selectedLessonId || '',
              warningMessage,
              selectedForSave: true
            });
          } else {
            drafts.push({
              pdfPageNumber: pdfIdx,
              printedPageNumber,
              method: 'unreadable',
              extractedText: '',
              heading: `صفحة ${printedPageNumber} — تتطلب مراجعة`,
              summary: '',
              chapterId: selectedChapterId || chapters[0]?.id || '',
              lessonId: '',
              warningMessage: warningMessage || 'الصفحة فارغة أو غير مقروءة بوضوح.',
              selectedForSave: false
            });
          }
        }
      }

      setExtractedDrafts(drafts);
      setExtractionProgress({
        current: limit,
        total: limit,
        textCount,
        ocrCount,
        statusText: `اكتمل الفحص: ${textCount} صفحة نصية مباشرة، ${ocrCount} صفحة بالذكاء البصري OCR (من أصل ${docTotal} صفحة في الملف).`
      });
      setStatusMessage(`تم استخراج ${textCount + ocrCount} صفحة بنجاح! راجع الصفحات أدناه ثم اضغط "حفظ الصفحات المستخرجة في قاعدة البيانات".`);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setErrorMessage('تم إلغاء رفع ملف الكتاب.');
      } else {
        console.error('PDF extract error:', err);
        setErrorMessage(err?.message || 'تعذر قراءة ملف PDF أو استخراج صفحاته.');
      }
    } finally {
      uploadAbortRef.current = null;
      setPdfUploadProgress(null);
      if (loadingTask) {
        await loadingTask.destroy().catch(() => {});
      }
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
      }
      setIsExtractingPdf(false);
    }
  };

  const handleSaveExtractedBatch = async () => {
    if (!selectedTextbook) return;
    const toSave = extractedDrafts.filter(
      d => d.selectedForSave && (d.extractedText.trim().length > 0 || d.method === 'unreadable')
    );
    if (toSave.length === 0) {
      setErrorMessage('لا توجد صفحات محددة للحفظ.');
      return;
    }

    setIsSavingBatch(true);
    setErrorMessage(null);
    try {
      for (const draft of toSave) {
        const isFailed = draft.method === 'unreadable' && !draft.extractedText.trim();
        await textbookService.upsertTextbookPage({
          textbookId: selectedTextbook.id,
          editionId: selectedTextbook.editionId || undefined,
          countryId: selectedTextbook.countryId || 'iq',
          stageId: selectedTextbook.stageId,
          gradeId: selectedTextbook.gradeId,
          branchId: selectedTextbook.branchId,
          subjectId: selectedTextbook.subjectId,
          pdfPageNumber: draft.pdfPageNumber,
          printedPageNumber: draft.printedPageNumber,
          pageNumber: draft.printedPageNumber,
          chapterId: draft.chapterId || undefined,
          lessonId: draft.lessonId || undefined,
          title: draft.heading || undefined,
          summary: draft.summary || draft.heading || undefined,
          extractedText: draft.extractedText,
          extractionMethod: isFailed ? 'failed' : (draft.method === 'ocr' ? 'ocr' : 'text'),
          extractionStatus: isFailed ? 'failed' : 'indexed',
          failureReason: isFailed ? (draft.warningMessage || 'تعذر استخراج النص بالـ OCR') : undefined,
          status: isFailed ? 'review' : 'published'
        });
      }

      const refreshedPages = await textbookService.getTextbookPages(selectedTextbook.id, { includeUnpublished: true });
      setPages(refreshedPages);
      setStatusMessage(`تم حفظ وتوثيق (${toSave.length}) صفحة في قاعدة البيانات وربطها بمصدر "${selectedTextbook.title}" بنجاح!`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حفظ الدفعة المستخرجة في قاعدة البيانات');
    } finally {
      setIsSavingBatch(false);
    }
  };

  const handleAiSuggestLinking = async () => {
    if (!extractedText.trim()) {
      setErrorMessage('يرجى كتابة أو لصق نص الصفحة أولاً ليقوم الذكاء الاصطناعي باقتراح الربط بالمنهج');
      return;
    }

    setIsAnalyzingAi(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const result = await aiLearningService.linkTextbookPage({
        pageNumber,
        extractedText,
        textbookTitle: selectedTextbook?.title,
        availableChapters: chapters.map(c => ({ id: c.id, title: c.title })),
        availableLessons: lessons.map(l => ({ id: l.id, title: l.title, chapterId: l.chapterId }))
      });

      setAiLinkingResult(result);

      if (result.suggestedChapterTitle) {
        const matched = chapters.find(c => c.title.includes(result.suggestedChapterTitle));
        if (matched) {
          setSelectedChapterId(matched.id);
          const lsns = await curriculumService.getLessonsByChapter(matched.id, true);
          setLessons(lsns);
          if (result.suggestedLessonTitle) {
            const matchedLsn = lsns.find(l => l.title.includes(result.suggestedLessonTitle));
            if (matchedLsn) setSelectedLessonId(matchedLsn.id);
          }
        }
      }

      if (result.heading || (result.extractedKeyTopics && result.extractedKeyTopics.length > 0)) {
        const topicsStr = result.extractedKeyTopics?.join('، ');
        setSummary(result.heading ? `${result.heading}${topicsStr ? ` - ${topicsStr}` : ''}` : (topicsStr || ''));
      }

      setStatusMessage(`اقترح الذكاء الاصطناعي ربط الصفحة بنسبة ثقة ${Math.round(result.confidence * 100)}%! يمكنك التعديل أو الحفظ.`);
    } catch (err: any) {
      setErrorMessage(err.message || 'فشل تحليل واقتراح ربط الصفحة');
    } finally {
      setIsAnalyzingAi(false);
    }
  };

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTextbook) {
      setErrorMessage('يرجى اختيار كتاب أولاً');
      return;
    }
    if (pageExtractionStatus === 'indexed' && !extractedText.trim()) {
      setErrorMessage('أدخل نص الصفحة أو غيّر حالة الاستخراج إلى failed / needs_ocr.');
      return;
    }

    setIsSavingPage(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await textbookService.upsertTextbookPage({
        textbookId: selectedTextbook.id,
        editionId: selectedTextbook.editionId || undefined,
        countryId: selectedTextbook.countryId || 'iq',
        stageId: selectedTextbook.stageId,
        gradeId: selectedTextbook.gradeId,
        branchId: selectedTextbook.branchId,
        subjectId: selectedTextbook.subjectId,
        pdfPageNumber: pdfPageNumberInput,
        printedPageNumber: pageNumber,
        pageNumber,
        chapterId: selectedChapterId || undefined,
        lessonId: selectedLessonId || undefined,
        extractedText,
        summary,
        extractionMethod: pageExtractionStatus === 'failed' ? 'failed' : 'manual',
        extractionStatus: pageExtractionStatus,
        failureReason: pageExtractionStatus === 'failed' ? (pageFailureReason || 'فشل الاستخراج اليدوي/البصري') : undefined,
        status: pageStatus,
        aiLinking: aiLinkingResult ? {
          suggestedChapterId: selectedChapterId,
          suggestedLessonId: selectedLessonId,
          suggestedChapterTitle: chapters.find(c => c.id === selectedChapterId)?.title,
          suggestedLessonTitle: lessons.find(l => l.id === selectedLessonId)?.title,
          extractedKeyTopics: aiLinkingResult.extractedKeyTopics,
          heading: aiLinkingResult.heading,
          confidence: aiLinkingResult.confidence,
          status: 'approved'
        } : undefined
      });

      setStatusMessage(`تم حفظ صفحة الكتاب (PDF ${pdfPageNumberInput} | مطبوعة ${pageNumber}) وربطها بالمنهج!`);
      const pList = await textbookService.getTextbookPages(selectedTextbook.id, { includeUnpublished: true });
      setPages(pList);

      setPdfPageNumberInput(prev => prev + 1);
      setPageNumber(prev => prev + 1);
      setExtractedText('');
      setSummary('');
      setPageFailureReason('');
      setAiLinkingResult(null);
    } catch (err: any) {
      setErrorMessage(err.message || 'تعذر حفظ الصفحة');
    } finally {
      setIsSavingPage(false);
    }
  };

  const handleLoadPageForRetry = (page: TextbookPage) => {
    setPdfPageNumberInput(page.pdfPageNumber ?? page.pageNumber);
    setPageNumber(page.printedPageNumber ?? page.pageNumber);
    setExtractedText(page.extractedText || '');
    setSummary(page.summary || page.title || '');
    setPageStatus((page.status as ContentWorkflowStatus) || 'published');
    setPageExtractionStatus(page.extractionStatus === 'failed' ? 'indexed' : (page.extractionStatus || 'indexed'));
    setPageFailureReason(page.failureReason || '');
    if (page.chapterId) setSelectedChapterId(page.chapterId);
    if (page.lessonId) setSelectedLessonId(page.lessonId);
    setStatusMessage(`تم تحميل صفحة PDF ${page.pdfPageNumber ?? page.pageNumber} في محرر الإدخال لإعادة فهرستها وحفظها.`);
  };

  const handleDeletePage = async (pageId: string) => {
    try {
      await textbookService.deleteTextbookPage(pageId);
      setPages(prev => prev.filter(p => p.id !== pageId));
      setStatusMessage('تم حذف الصفحة من فهرس الكتاب.');
    } catch (e: any) {
      setErrorMessage(e?.message || 'تعذر حذف الصفحة');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-700 to-indigo-900 text-white p-6 rounded-2xl shadow-lg flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/20 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <BookOpen className="w-3.5 h-3.5" />
            إدارة الكتاب المنهجي والمصادر المعتمدة
          </div>
          <h2 className="text-2xl font-black font-cairo">الكتاب المنهجي الرسمي (المصدر المعتمد)</h2>
          <p className="text-blue-100 text-xs sm:text-sm mt-1 max-w-2xl">
            رفع الكتب المنهجية الرسمية (ملف PDF واحد أو 6 ملفات PDF مستقلة للفصول) مع فحص الترقيم والإزاحة المستقلة والتعرف البصري (OCR) ومعاينة ما قبل الاستيراد.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white/15 p-1.5 rounded-xl backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setStudioMode('multi_chapter')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all',
              studioMode === 'multi_chapter'
                ? 'bg-white text-indigo-900 shadow-sm'
                : 'text-white hover:bg-white/10'
            )}
          >
            <Layers className="w-4 h-4" />
            <span>استيراد متعدد الفصول (6 ملفات PDF)</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('standard')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all',
              studioMode === 'standard'
                ? 'bg-white text-indigo-900 shadow-sm'
                : 'text-white hover:bg-white/10'
            )}
          >
            <FileText className="w-4 h-4" />
            <span>الإدارة المفردة وصفحات الكتاب</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl flex items-center gap-2 text-sm font-bold">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl flex items-center gap-2 text-sm font-bold">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {studioMode === 'multi_chapter' && (
        <MultiChapterImporter
          textbooks={textbooks}
          selectedTextbook={selectedTextbook}
          chapters={chapters}
          allUnits={allUnits}
          allLessons={allLessons}
          stages={stages}
          grades={grades}
          branches={branches}
          subjects={subjects}
          bookEditions={bookEditions}
          onImportSaved={async (savedId) => {
            await loadData();
            const refreshed = await textbookService.getTextbook(savedId);
            if (refreshed) {
              syncSelectedBookFields(refreshed);
              const pList = await textbookService.getTextbookPages(savedId, { includeUnpublished: true });
              setPages(pList);
            }
          }}
        />
      )}

      {/* Grid: Create Book + Add/Extract Pages */}
      <div className={cn('grid grid-cols-1 lg:grid-cols-3 gap-6', studioMode === 'multi_chapter' && 'hidden')}>
        {/* Left Col: Books List & Register Book */}
        <div className="space-y-6">
          <Card className="border border-slate-200 shadow-sm p-4 space-y-4">
            <h3 className="font-bold text-sm text-slate-900 font-cairo flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" />
              الكتب المنهجية المسجلة ({textbooks.length})
            </h3>
            {isLoading ? (
              <div className="py-6 flex justify-center text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            ) : textbooks.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 text-center">
                لا توجد كتب مسجلة في Firestore حالياً. سجّل أول كتاب منهجي من النموذج أدناه.
              </div>
            ) : (
              <div className="space-y-2">
                {textbooks.map(tb => (
                  <div
                    key={tb.id}
                    onClick={() => handleSelectTextbook(tb)}
                    className={cn(
                      "p-3 rounded-xl border text-xs cursor-pointer transition-all",
                      selectedTextbook?.id === tb.id
                        ? "border-blue-500 bg-blue-50/80 font-bold text-blue-900 shadow-xs"
                        : "border-slate-200 hover:bg-slate-50 text-slate-700"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-sm">{tb.title}</div>
                      <span className={cn(
                        'px-2 py-0.5 rounded-full text-[10px] font-bold',
                        tb.status === 'published'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      )}>
                        {tb.status === 'published' ? 'منشور' : tb.status === 'review' ? 'مراجعة' : tb.status === 'approved' ? 'معتمد' : 'مسودة'}
                      </span>
                    </div>
                    <div className="text-slate-500 text-[11px] mt-0.5">
                      {tb.subject || 'الرياضيات'} • {tb.edition || tb.grade || 'السادس العلمي'} • {tb.totalPages || 0} صفحة
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Form to Register New Book with Iraqi Hierarchy Links */}
          <form onSubmit={handleCreateTextbook} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3 text-xs">
            <h4 className="font-bold text-slate-800 font-cairo">تسجيل كتاب رسمي جديد</h4>
            <div>
              <label className="block font-bold text-slate-600 mb-1">اسم الكتاب:</label>
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-600 mb-1">المرحلة:</label>
                <select
                  aria-label="المرحلة الدراسية"
                  value={newStageId}
                  onChange={(e) => setNewStageId(e.target.value)}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  {stages.map(st => (
                    <option key={st.id} value={st.id}>{st.nameAr}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">الصف:</label>
                <select
                  aria-label="الصف الدراسي"
                  value={newGradeId}
                  onChange={(e) => {
                    const gId = e.target.value;
                    setNewGradeId(gId);
                    const g = grades.find(x => x.id === gId);
                    if (g) setNewGradeName(g.nameAr);
                  }}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  {grades.filter(g => !newStageId || g.stageId === newStageId).map(g => (
                    <option key={g.id} value={g.id}>{g.nameAr}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-600 mb-1">الفرع:</label>
                <select
                  aria-label="الفرع الدراسي"
                  value={newBranchId}
                  onChange={(e) => setNewBranchId(e.target.value)}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  {branches.map(br => (
                    <option key={br.id} value={br.id}>{br.nameAr}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">المادة:</label>
                <select
                  aria-label="المادة الدراسية"
                  value={newSubjectId}
                  onChange={(e) => {
                    const sId = e.target.value;
                    setNewSubjectId(sId);
                    const s = subjects.find(x => x.id === sId);
                    if (s) setNewSubjectName(s.nameAr);
                  }}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  {subjects.map(sub => (
                    <option key={sub.id} value={sub.id}>{sub.nameAr}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-600 mb-1">الطبعة / السنة:</label>
                <Input value={edition} onChange={(e) => setEdition(e.target.value)} required />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">حالة النشر:</label>
                <select
                  aria-label="حالة نشر الكتاب الجديد"
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as ContentWorkflowStatus)}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  <option value="draft">مسودة (Draft)</option>
                  <option value="review">قيد المراجعة (Review)</option>
                  <option value="approved">معتمد (Approved)</option>
                  <option value="published">منشور (Published)</option>
                </select>
              </div>
            </div>
            {bookEditions.length > 0 && (
              <div>
                <label className="block font-bold text-slate-600 mb-1">معرف الطبعة الرسمية (Edition):</label>
                <select
                  aria-label="معرف الطبعة"
                  value={newEditionId}
                  onChange={(e) => setNewEditionId(e.target.value)}
                  className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                >
                  <option value="">بدون طبعة منفصلة</option>
                  {bookEditions.map(ed => (
                    <option key={ed.id} value={ed.id}>{ed.title} — {ed.editionNumber || ed.academicYear}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-600 mb-1">عدد الصفحات:</label>
                <Input type="number" value={totalPages} onChange={(e) => setTotalPages(Number(e.target.value))} />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">فارق الترقيم (Offset):</label>
                <Input type="number" value={pdfPageOffset} onChange={(e) => setPdfPageOffset(Number(e.target.value))} />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">رابط ملف PDF:</label>
              <Input value={pdfUrl} onChange={(e) => setPdfUrl(e.target.value)} placeholder="https://.../textbook.pdf" />
            </div>
            <Button type="submit" disabled={isCreatingTextbook} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs">
              {isCreatingTextbook ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              تسجيل الكتاب
            </Button>
          </form>
        </div>

        {/* Right Col: PDF Extraction + Edit Book + Add Page */}
        <div className="lg:col-span-2 space-y-6">
          {/* Selected Textbook Configuration */}
          {selectedTextbook && (
            <form onSubmit={handleSaveBookSettings} className="bg-white border border-blue-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-blue-600" />
                  <h3 className="font-bold text-base text-slate-900 font-cairo">
                    إعدادات الكتاب المنهجي ورابط PDF
                  </h3>
                </div>
                <a
                  href={`/student/textbooks/${selectedTextbook.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-bold bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-200 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>فتح في القارئ الذكي</span>
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">عنوان الكتاب:</label>
                  <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الطبعة / الاعتماد الوزاري:</label>
                  <Input value={editEdition} onChange={(e) => setEditEdition(e.target.value)} />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">حالة سير العمل:</label>
                  <select
                    aria-label="حالة سير العمل للكتاب"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ContentWorkflowStatus)}
                    className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50 font-bold"
                  >
                    <option value="draft">مسودة (Draft)</option>
                    <option value="review">مراجعة (Review)</option>
                    <option value="approved">معتمد (Approved)</option>
                    <option value="published">منشور للطلاب (Published)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">إجمالي الصفحات:</label>
                  <Input type="number" value={editTotalPages} onChange={(e) => setEditTotalPages(Number(e.target.value))} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">المرحلة:</label>
                  <select
                    aria-label="تعديل المرحلة"
                    value={editStageId}
                    onChange={(e) => setEditStageId(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                  >
                    {stages.map(st => <option key={st.id} value={st.id}>{st.nameAr}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الصف:</label>
                  <select
                    aria-label="تعديل الصف"
                    value={editGradeId}
                    onChange={(e) => setEditGradeId(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                  >
                    {grades.map(g => <option key={g.id} value={g.id}>{g.nameAr}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الفرع:</label>
                  <select
                    aria-label="تعديل الفرع"
                    value={editBranchId}
                    onChange={(e) => setEditBranchId(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                  >
                    {branches.map(br => <option key={br.id} value={br.id}>{br.nameAr}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">المادة:</label>
                  <select
                    aria-label="تعديل المادة"
                    value={editSubjectId}
                    onChange={(e) => setEditSubjectId(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg p-2 bg-slate-50"
                  >
                    {subjects.map(sub => <option key={sub.id} value={sub.id}>{sub.nameAr}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">رابط ملف PDF للكتاب:</label>
                  <Input
                    value={editPdfUrl}
                    onChange={(e) => setEditPdfUrl(e.target.value)}
                    placeholder="https://.../textbook.pdf"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">يمكنك استخدام مسار محلي أو رابط Firebase Storage</p>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">فارق ترقيم الصفحات (Offset):</label>
                  <Input
                    type="number"
                    value={editPdfPageOffset}
                    onChange={(e) => setEditPdfPageOffset(Number(e.target.value))}
                  />
                  <p className="text-[10px] text-slate-400 mt-1">مثال: إذا كانت صفحة 1 المطبوعة تبدأ عند صفحة 5 في PDF، اجعل الفارق -4</p>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  disabled={isSavingBookSettings}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 py-2 rounded-xl flex items-center gap-2"
                >
                  {isSavingBookSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>حفظ إعدادات الكتاب</span>
                </Button>
              </div>
            </form>
          )}

          {/* Automated PDF Upload + Multi-Page Text Extraction + Scanned Page OCR Pipeline */}
          {selectedTextbook && (
            <div className="bg-white border border-indigo-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 font-cairo flex items-center gap-2">
                    <FileUp className="w-5 h-5 text-indigo-600" />
                    رفع ملف PDF واستخراج الصفحات تلقائياً (Text + OCR)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    يقرأ النصوص الرقمية مباشرة عبر PDF.js، ويطبّق التعرف البصري الذكي (OCR) تلقائياً على الصفحات المصوّرة دون اختلاق أي نص.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    اختر ملف PDF من جهازك (حتى 1 جيجابايت) أو Google Drive:
                  </label>
                  <input
                    ref={pdfFileInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handlePdfFileChange}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2 bg-slate-50 file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700"
                  />
                </div>
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDrivePickerOpen(true)}
                    className="w-full h-10 border-blue-200 text-blue-700 hover:bg-blue-50 font-bold text-xs gap-2"
                  >
                    <HardDrive className="w-4 h-4" />
                    <span>استيراد من Google Drive</span>
                  </Button>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الحد الأقصى للصفحات بالدفعة:</label>
                  <Input
                    type="number"
                    min={1}
                    max={300}
                    value={maxPagesToExtract}
                    onChange={(e) => setMaxPagesToExtract(Number(e.target.value))}
                  />
                </div>
              </div>
              {selectedPdfFile && (
                <div className="text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2 tabular-nums">
                  الملف المحدد حالياً: {selectedPdfFile.name} ({formatFileSizeAr(selectedPdfFile.size)})
                </div>
              )}

              {isExtractingPdf && pdfUploadProgress && (
                <UploadProgressCard
                  fileName={pdfUploadProgress.fileName}
                  uploadedBytes={pdfUploadProgress.uploadedBytes}
                  totalBytes={pdfUploadProgress.totalBytes}
                  percent={pdfUploadProgress.percent}
                  speedBytesPerSec={pdfUploadProgress.speedBytesPerSec}
                  etaSeconds={pdfUploadProgress.etaSeconds}
                  currentChunk={pdfUploadProgress.currentChunk}
                  totalChunks={pdfUploadProgress.totalChunks}
                  stageTone={pdfUploadProgress.phase === 'completed' ? 'completed' : 'uploading'}
                  stageText={pdfUploadProgress.stageLabel || 'جاري رفع ملف الكتاب...'}
                  onCancel={() => uploadAbortRef.current?.abort()}
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  onClick={handleExtractPdfAndOcr}
                  disabled={isExtractingPdf}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl flex items-center gap-2"
                >
                  {isExtractingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanText className="w-4 h-4" />}
                  <span>{selectedPdfFile ? 'رفع PDF واستخراج الصفحات (Text + OCR)' : 'استخراج صفحات PDF الحالي (Text + OCR)'}</span>
                </Button>

                {extractedDrafts.length > 0 && (
                  <Button
                    type="button"
                    onClick={handleSaveExtractedBatch}
                    disabled={isSavingBatch}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl flex items-center gap-2"
                  >
                    {isSavingBatch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                    <span>حفظ الصفحات المستخرجة ({extractedDrafts.filter(d => d.selectedForSave).length})</span>
                  </Button>
                )}
              </div>

              {extractionProgress && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>{extractionProgress.statusText}</span>
                    <span className="tabular-nums text-indigo-700">
                      {extractionProgress.current}/{extractionProgress.total}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{
                        width: `${Math.min(100, Math.round((extractionProgress.current / Math.max(1, extractionProgress.total)) * 100))}%`
                      }}
                    />
                  </div>
                </div>
              )}

              {extractedDrafts.length > 0 && (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {extractedDrafts.map((draft, idx) => (
                    <div
                      key={draft.pdfPageNumber}
                      className={cn(
                        'p-3 rounded-xl border text-xs space-y-2',
                        draft.method === 'unreadable'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-slate-50/70 border-slate-200'
                      )}
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={draft.selectedForSave}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setExtractedDrafts(prev =>
                                prev.map((item, i) => i === idx ? { ...item, selectedForSave: checked } : item)
                              );
                            }}
                          />
                          <span className="font-bold text-blue-800 bg-blue-100 px-2 py-0.5 rounded font-mono">
                            PDF {draft.pdfPageNumber} (مطبوعة ص {draft.printedPageNumber})
                          </span>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded font-bold text-[10px]',
                              draft.method === 'text'
                                ? 'bg-emerald-100 text-emerald-800'
                                : draft.method === 'ocr'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-amber-200 text-amber-900'
                            )}
                          >
                            {draft.method === 'text' ? 'نص PDF مباشر' : draft.method === 'ocr' ? 'استخراج بصري OCR' : 'غير مقروءة'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            aria-label="ربط الفصل"
                            value={draft.chapterId}
                            onChange={(e) => {
                              const chId = e.target.value;
                              setExtractedDrafts(prev =>
                                prev.map((item, i) => i === idx ? { ...item, chapterId: chId, lessonId: '' } : item)
                              );
                            }}
                            className="border border-slate-200 rounded-lg px-2 py-1 bg-white text-[11px]"
                          >
                            <option value="">بدون فصل</option>
                            {chapters.map(ch => (
                              <option key={ch.id} value={ch.id}>{ch.title}</option>
                            ))}
                          </select>
                          <select
                            aria-label="ربط الدرس"
                            value={draft.lessonId}
                            onChange={(e) => {
                              const lId = e.target.value;
                              setExtractedDrafts(prev =>
                                prev.map((item, i) => i === idx ? { ...item, lessonId: lId } : item)
                              );
                            }}
                            className="border border-slate-200 rounded-lg px-2 py-1 bg-white text-[11px]"
                          >
                            <option value="">بدون درس</option>
                            {allLessons
                              .filter(l => !draft.chapterId || l.chapterId === draft.chapterId)
                              .map(l => (
                                <option key={l.id} value={l.id}>{l.title}</option>
                              ))}
                          </select>
                        </div>
                      </div>

                      {draft.warningMessage && (
                        <p className="text-[11px] text-amber-800 font-semibold">{draft.warningMessage}</p>
                      )}

                      <textarea
                        rows={2}
                        value={draft.extractedText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setExtractedDrafts(prev =>
                            prev.map((item, i) => i === idx ? { ...item, extractedText: val } : item)
                          );
                        }}
                        placeholder="النص المستخرج..."
                        className="w-full rounded-lg border border-slate-200 bg-white p-2 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Manual Single Page Entry Form */}
          <form onSubmit={handleSavePage} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
            <h3 className="font-bold text-base text-slate-900 font-cairo flex items-center gap-2 border-b border-slate-100 pb-3">
              <FileText className="w-5 h-5 text-blue-600" />
              إدخال وتوثيق صفحة مفردة يدوياً
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم صفحة PDF:</label>
                <Input
                  type="number"
                  min={1}
                  value={pdfPageNumberInput}
                  onChange={(e) => {
                    const pdfVal = Number(e.target.value);
                    setPdfPageNumberInput(pdfVal);
                    const offset = Number(selectedTextbook?.pdfPageOffset || 0);
                    const calc = pdfVal + offset;
                    if (calc > 0) setPageNumber(calc);
                  }}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم الصفحة المطبوع:</label>
                <Input
                  type="number"
                  min={1}
                  value={pageNumber}
                  onChange={(e) => setPageNumber(Number(e.target.value))}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الفصل المنهجي:</label>
                <select
                  value={selectedChapterId}
                  onChange={(e) => handleChapterChange(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                >
                  {chapters.map(ch => (
                    <option key={ch.id} value={ch.id}>{ch.title}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">الدرس المرتبط:</label>
                <select
                  value={selectedLessonId}
                  onChange={(e) => setSelectedLessonId(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                >
                  <option value="">غير محدد</option>
                  {lessons.map(lsn => (
                    <option key={lsn.id} value={lsn.id}>{lsn.title}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">حالة الاستخراج / OCR:</label>
                <select
                  aria-label="حالة الاستخراج"
                  value={pageExtractionStatus}
                  onChange={(e) => setPageExtractionStatus(e.target.value as TextbookPageExtractionStatus)}
                  className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                >
                  <option value="indexed">مفهرسة (Indexed)</option>
                  <option value="needs_ocr">تحتاج OCR (Needs OCR)</option>
                  <option value="failed">فشل الاستخراج (Failed)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">حالة نشر الصفحة:</label>
                <select
                  aria-label="حالة نشر الصفحة"
                  value={pageStatus}
                  onChange={(e) => setPageStatus(e.target.value as ContentWorkflowStatus)}
                  className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-slate-50"
                >
                  <option value="published">منشور للطلاب (Published)</option>
                  <option value="review">قيد المراجعة (Review)</option>
                  <option value="draft">مسودة (Draft)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سبب الفشل (إن وجد):</label>
                <Input
                  value={pageFailureReason}
                  onChange={(e) => setPageFailureReason(e.target.value)}
                  placeholder="مثال: صفحة مطموسة تتطلب إعادة مسح"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملخص محتوى الصفحة / عنوان الموضوع:</label>
              <Input
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="مثلاً: مبرهنة رول، الشروط الهندسية والمثال الأول"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                النص المنهجي المأخوذ من الكتاب (تعريفات، نظريات، نص المسائل):
              </label>
              <textarea
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                rows={4}
                className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                placeholder="اكتب أو الصق نص صفحة الكتاب بأمانة ودقة..."
                required={pageExtractionStatus === 'indexed'}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  onClick={handleAiSuggestLinking}
                  disabled={isAnalyzingAi || !extractedText.trim()}
                  className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold gap-1.5 text-xs"
                >
                  {isAnalyzingAi ? <Loader2 className="w-4 h-4 animate-spin text-indigo-600" /> : <Sparkles className="w-4 h-4 text-indigo-600" />}
                  اقتراح الربط بالمنهج تلقائياً (AI)
                </Button>

                {aiLinkingResult && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                    دقة الاقتراح: {Math.round(aiLinkingResult.confidence * 100)}%
                  </span>
                )}
              </div>

              <Button
                type="submit"
                disabled={isSavingPage}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold gap-2 text-xs px-6"
              >
                {isSavingPage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                حفظ الصفحة وربطها بالمنهج
              </Button>
            </div>
          </form>

          {/* Saved Pages for this Textbook */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-sm text-slate-900 font-cairo flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                الصفحات الموثقة لهذا الكتاب ({pages.length})
              </h4>
              <div className="flex gap-1.5 text-[11px]">
                {(['all', 'indexed', 'needs_ocr', 'failed'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setPagesFilter(f)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg border font-bold',
                      pagesFilter === f
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {f === 'all' ? 'الكل' : f === 'indexed' ? 'مفهرسة' : f === 'needs_ocr' ? 'تحتاج OCR' : 'فاشلة'}
                  </button>
                ))}
              </div>
            </div>

            {pages.filter(p => pagesFilter === 'all' || (p.extractionStatus || 'indexed') === pagesFilter).length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs border border-dashed rounded-xl bg-slate-50">
                لا توجد صفحات مطابقة لهذا التصفية حالياً.
              </div>
            ) : (
              <div className="space-y-2">
                {pages
                  .filter(p => pagesFilter === 'all' || (p.extractionStatus || 'indexed') === pagesFilter)
                  .map(page => (
                  <div key={page.id} className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 max-w-xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-blue-700 font-mono bg-blue-50 px-2 py-0.5 rounded">
                          PDF {page.pdfPageNumber ?? page.pageNumber} | مطبوعة {page.printedPageNumber ?? page.pageNumber}
                        </span>
                        <span className={cn(
                          'px-2 py-0.5 rounded font-bold text-[10px]',
                          page.extractionStatus === 'failed'
                            ? 'bg-rose-100 text-rose-800'
                            : page.extractionStatus === 'needs_ocr'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        )}>
                          {page.extractionStatus || 'indexed'}
                        </span>
                        <span className="font-bold text-slate-800">{page.summary || page.title || 'تمارين وأمثلة منهجية'}</span>
                      </div>
                      <p className="text-slate-500 text-[11px] truncate max-w-md">
                        {page.extractionStatus === 'failed' ? (page.failureReason || 'فشل الاستخراج') : page.extractedText}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {(page.extractionStatus === 'failed' || page.extractionStatus === 'needs_ocr') && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleLoadPageForRetry(page)}
                          className="text-[11px] h-7 px-2 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                        >
                          إعادة المعالجة
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePage(page.id)}
                        className="text-red-500 hover:text-red-700 p-1.5"
                        title="حذف الصفحة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <GoogleDrivePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        mode="single"
        title="اختيار ملف الكتاب المنهجي من Google Drive"
        subtitle="اختر ملف PDF للكتاب ليتم استخراج صفحاته وفهرستها عبر OCR."
        onFilesImported={(files) => {
          if (files[0]) {
            setSelectedPdfFile(files[0]);
            setErrorMessage(null);
            setStatusMessage(
              `تم استيراد "${files[0].name}" من Google Drive (${Math.max(1, Math.round(files[0].size / 1024))} KB). اضغط استخراج الصفحات لبدء الفهرسة.`
            );
          }
        }}
      />
    </div>
  );
}
