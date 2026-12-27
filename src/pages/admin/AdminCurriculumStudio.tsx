import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  ScanText,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { getAuthHeaders, parseJsonResponse } from '../../lib/api';
import { pdfjsLib, PDFJS_CMAP_URL } from '../../lib/pdfjsSetup';
import { renderPdfPageToOptimizedImage } from '../../lib/pdfPageRenderer';
import {
  fetchCurriculumCatalog,
  fetchTextbookTree,
} from '../../services/universalCurriculumService';
import {
  fetchLibraryPdfsForStudio,
  fetchSignedPreviewUrlByFileId,
  fileToDataUrl,
  ingestSolutionsBatch,
  ingestTextbookBatch,
  uploadStudioFile,
  type RenderedPagePayload,
  type SolutionIngestMatchItem,
} from '../../services/curriculumStudioService';
import type { EducationalFileRecord } from '../../types/educationalFiles';
import type {
  CurriculumCatalogResponse,
  TextbookUnitTreeNode,
} from '../../../shared/curriculumTypes';
import {
  StudioAddEntityModal,
  type AddEntityKind,
} from '../../components/admin/StudioAddEntityModal';
import { StudioAuditTab } from '../../components/admin/StudioAuditTab';

type StudioTab = 'textbook' | 'solutions' | 'audit';

export function AdminCurriculumStudio() {
  const [activeTab, setActiveTab] = useState<StudioTab>('textbook');

  const [catalog, setCatalog] = useState<CurriculumCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [seedingDefault, setSeedingDefault] = useState(false);
  const [seedFeedback, setSeedFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [stageId, setStageId] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [textbookId, setTextbookId] = useState('');
  const [units, setUnits] = useState<TextbookUnitTreeNode[]>([]);
  const [targetUnitId, setTargetUnitId] = useState('');
  const [addModalKind, setAddModalKind] = useState<AddEntityKind | null>(null);

  // Shared Library PDFs (reuse already-uploaded files without re-uploading)
  const [libraryPdfs, setLibraryPdfs] = useState<EducationalFileRecord[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [selectedBookLibraryFileId, setSelectedBookLibraryFileId] = useState('');
  const [selectedSolLibraryFileId, setSelectedSolLibraryFileId] = useState('');

  // Tab 1: Textbook Upload & Extraction state
  const [bookFile, setBookFile] = useState<File | null>(null);
  const [bookTotalPages, setBookTotalPages] = useState<number>(0);
  const [pageStart, setPageStart] = useState<number>(1);
  const [pageEnd, setPageEnd] = useState<number>(5);
  const [bookRunning, setBookRunning] = useState(false);
  const [bookProgress, setBookProgress] = useState<string>('');
  const [bookProgressPct, setBookProgressPct] = useState<number>(0);
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookSummary, setBookSummary] = useState<{
    insertedUnits: number;
    insertedSets: number;
    insertedExercises: number;
    insertedChunks: number;
  } | null>(null);

  // Tab 2: Solutions Upload & Auto-Match state
  const [solutionFiles, setSolutionFiles] = useState<File[]>([]);
  const [solRunning, setSolRunning] = useState(false);
  const [solProgress, setSolProgress] = useState<string>('');
  const [solError, setSolError] = useState<string | null>(null);
  const [solSummary, setSolSummary] = useState<{
    solutionsExtracted: number;
    matchedCount: number;
    createdExtraExercises: number;
    verifiedCount: number;
    flaggedCount: number;
    pendingCount: number;
  } | null>(null);
  const [solMatches, setSolMatches] = useState<SolutionIngestMatchItem[]>([]);

  const applyPreferredSelection = (data: CurriculumCatalogResponse) => {
    const preferredStage =
      data.stages.find((s) => s.id === 'stage-preparatory-iq') || data.stages[0];
    if (!preferredStage) return;
    setStageId(preferredStage.id);
    const preferredGrade =
      preferredStage.grades.find((g) => g.id === 'grade-6th-scientific-iq') ||
      preferredStage.grades[0];
    if (!preferredGrade) return;
    setGradeId(preferredGrade.id);
    const preferredSubject =
      preferredGrade.subjects.find(
        (s) => s.id === 'subject-math-6th-sci-iq' || s.title.includes('الرياضيات')
      ) || preferredGrade.subjects[0];
    if (!preferredSubject) return;
    setSubjectId(preferredSubject.id);
    const preferredBook =
      preferredSubject.textbooks.find((tb) => tb.id === 'textbook-math-6th-sci-2025-ed13') ||
      preferredSubject.textbooks[0];
    if (preferredBook) {
      setTextbookId(preferredBook.id);
    }
  };

  const loadCatalog = async (keepSelection = true) => {
    setLoadingCatalog(true);
    try {
      const data = await fetchCurriculumCatalog();
      setCatalog(data);
      if (!keepSelection || !stageId || !textbookId) {
        applyPreferredSelection(data);
      }
    } catch {
      // Quiet empty state when catalog unavailable
    } finally {
      setLoadingCatalog(false);
    }
  };

  const handleSeedDefaultCurriculum = async () => {
    setSeedingDefault(true);
    setSeedFeedback(null);
    try {
      const res = await fetch('/api/curriculum/seed-default', {
        method: 'POST',
        headers: await getAuthHeaders(),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(data?.error || 'تعذر تهيئة المنهج العراقي الافتراضي.');
      }
      await loadCatalog(false);
      if (data?.stage?.id) setStageId(data.stage.id);
      if (data?.grade?.id) setGradeId(data.grade.id);
      if (data?.subject?.id) setSubjectId(data.subject.id);
      if (data?.textbook?.id) setTextbookId(data.textbook.id);
      setSeedFeedback({
        type: 'success',
        text: 'تمت تهيئة واختيار كتاب الرياضيات للصف السادس العلمي العراقي بنجاح.',
      });
    } catch (err: any) {
      setSeedFeedback({
        type: 'error',
        text: err?.message || 'تعذر تهيئة المنهج الافتراضي. تحقق من صلاحيات المدير واتصال Supabase.',
      });
    } finally {
      setSeedingDefault(false);
    }
  };

  const loadLibraryPdfs = async () => {
    setLoadingLibrary(true);
    try {
      const files = await fetchLibraryPdfsForStudio();
      setLibraryPdfs(files);
    } finally {
      setLoadingLibrary(false);
    }
  };

  useEffect(() => {
    void loadCatalog(false);
    void loadLibraryPdfs();
  }, []);

  useEffect(() => {
    if (!textbookId) {
      setUnits([]);
      setTargetUnitId('');
      return;
    }
    fetchTextbookTree(textbookId)
      .then((res) => setUnits(res.units || []))
      .catch(() => setUnits([]));
  }, [textbookId]);

  const stages = catalog?.stages || [];
  const selectedStage = useMemo(() => stages.find((s) => s.id === stageId) || null, [stages, stageId]);
  const grades = selectedStage?.grades || [];
  const selectedGrade = useMemo(() => grades.find((g) => g.id === gradeId) || null, [grades, gradeId]);
  const subjects = selectedGrade?.subjects || catalog?.unassignedSubjects || [];
  const selectedSubject = useMemo(() => subjects.find((s) => s.id === subjectId) || null, [subjects, subjectId]);
  const textbooks = selectedSubject?.textbooks || [];
  const hasAnyTextbooksInCatalog = useMemo(
    () =>
      stages.some((st) =>
        st.grades.some((g) => g.subjects.some((subj) => (subj.textbooks || []).length > 0))
      ) || (catalog?.unassignedSubjects || []).some((subj) => (subj.textbooks || []).length > 0),
    [stages, catalog]
  );

  const bookMissingReasons = useMemo(() => {
    const missing: string[] = [];
    if (!textbookId) missing.push('اختر الكتاب أولاً من الشريط العلوي');
    if (!bookFile && !selectedBookLibraryFileId) missing.push('اختر ملف PDF من جهازك أو من المكتبة');
    return missing;
  }, [textbookId, bookFile, selectedBookLibraryFileId]);

  const solMissingReasons = useMemo(() => {
    const missing: string[] = [];
    if (!textbookId) missing.push('اختر الكتاب أولاً من الشريط العلوي');
    if (!solutionFiles.length && !selectedSolLibraryFileId) {
      missing.push('اختر ملف PDF أو صوراً للحلول من جهازك أو من المكتبة');
    }
    return missing;
  }, [textbookId, solutionFiles.length, selectedSolLibraryFileId]);

  const handleBookFileSelected = async (file: File | null) => {
    setBookFile(file);
    if (file) setSelectedBookLibraryFileId('');
    setBookSummary(null);
    setBookError(null);
    if (!file) {
      setBookTotalPages(0);
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buf, cMapUrl: PDFJS_CMAP_URL, cMapPacked: true }).promise;
      setBookTotalPages(doc.numPages);
      setPageStart(1);
      setPageEnd(Math.min(doc.numPages, 5));
      await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
    } catch {
      setBookTotalPages(0);
    }
  };

  const handleBookLibrarySelected = async (fileId: string) => {
    setSelectedBookLibraryFileId(fileId);
    setBookSummary(null);
    setBookError(null);
    if (!fileId) {
      setBookTotalPages(0);
      return;
    }
    setBookFile(null);
    try {
      const signed = await fetchSignedPreviewUrlByFileId(fileId);
      const doc = await pdfjsLib.getDocument({
        url: signed.url,
        cMapUrl: PDFJS_CMAP_URL,
        cMapPacked: true,
      }).promise;
      setBookTotalPages(doc.numPages);
      setPageStart(1);
      setPageEnd(Math.min(doc.numPages, 5));
      await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
    } catch (err: any) {
      setBookTotalPages(0);
      setBookError(err?.message || 'تعذر معاينة ملف المكتبة المحدد.');
    }
  };

  const handleStartTextbookIngestion = async () => {
    if (!textbookId) {
      setBookError('يرجى اختيار الكتاب أولاً من الشريط العلوي.');
      return;
    }
    if (!bookFile && !selectedBookLibraryFileId) {
      setBookError('يرجى اختيار ملف PDF للكتاب أو تحديد ملف مرفوع مسبقاً من المكتبة.');
      return;
    }

    setBookRunning(true);
    setBookError(null);
    setBookSummary(null);
    setBookProgressPct(2);
    setBookProgress('جاري تجهيز الكتاب...');

    try {
      let sourceStorageKey: string | null = null;
      let sourceFileId: string | null = null;
      let sourceFileName = '';
      let pdfDoc: any;

      if (bookFile) {
        const uploaded = await uploadStudioFile({
          file: bookFile,
          textbookId,
          subjectName: selectedSubject?.title || 'الرياضيات (السادس العلمي)',
          category: 'textbook',
          onProgress: (prog) => {
            setBookProgress(prog.stageLabel);
            setBookProgressPct(Math.round(prog.percent * 0.45));
          },
        });
        sourceStorageKey = uploaded.storageKey;
        sourceFileId = uploaded.fileId;
        sourceFileName = bookFile.name;
        void loadLibraryPdfs();

        const buf = await bookFile.arrayBuffer();
        pdfDoc = await pdfjsLib.getDocument({
          data: buf,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
        }).promise;
      } else {
        setBookProgress('جاري جلب الملف المرفوع مسبقاً من Supabase Storage...');
        const signed = await fetchSignedPreviewUrlByFileId(selectedBookLibraryFileId);
        sourceStorageKey = signed.storageKey || null;
        sourceFileId = selectedBookLibraryFileId;
        sourceFileName = signed.fileName || 'library-textbook.pdf';
        setBookProgressPct(25);
        pdfDoc = await pdfjsLib.getDocument({
          url: signed.url,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
        }).promise;
      }

      const start = Math.max(1, Math.min(pageStart, pdfDoc.numPages));
      const end = Math.max(start, Math.min(pageEnd, pdfDoc.numPages));
      const total = end - start + 1;

      const totals = {
        insertedUnits: 0,
        insertedSets: 0,
        insertedExercises: 0,
        insertedChunks: 0,
      };

      // Send 2 rendered page images per request to stay safely under Vercel 4.5MB limit & timeout
      const BATCH_SIZE = 2;
      for (let p = start; p <= end; p += BATCH_SIZE) {
        const batchNums: number[] = [];
        const renderedPages: RenderedPagePayload[] = [];
        const batchEnd = Math.min(end, p + BATCH_SIZE - 1);

        for (let pageNum = p; pageNum <= batchEnd; pageNum++) {
          batchNums.push(pageNum);
          setBookProgress(`جاري تصيير الصفحة ${pageNum} من ${end} بدقة عالية للرؤية...`);
          const page = await pdfDoc.getPage(pageNum);
          const img = await renderPdfPageToOptimizedImage(page, {
            targetScale: 1.5,
            maxDimensionPx: 1450,
            jpegQuality: 0.84,
          });
          renderedPages.push({
            pageNumber: pageNum,
            mimeType: img.mimeType,
            dataBase64: img.dataUrl,
          });
        }

        setBookProgress(`جاري التفكيك البصري الذكي للصفحات ${batchNums.join('–')}...`);
        const res = await ingestTextbookBatch({
          textbookId,
          fileId: sourceFileId,
          storageKey: sourceStorageKey,
          sourceStorageKey,
          sourceFileName,
          pageStart: batchNums[0],
          pageEnd: batchNums[batchNums.length - 1],
          pages: renderedPages,
        });

        totals.insertedUnits += res.summary.insertedUnits;
        totals.insertedSets += res.summary.insertedSets;
        totals.insertedExercises += res.summary.insertedExercises;
        totals.insertedChunks += res.summary.insertedChunks;

        const doneCount = batchEnd - start + 1;
        setBookProgressPct(Math.round(45 + (doneCount / total) * 55));
      }

      await (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy?.();
      setBookSummary(totals);
      setBookProgress('اكتمل التفكيك البصري للكتاب! راجع المقاطع والتمارين في تبويب التدقيق.');
      setBookProgressPct(100);
    } catch (err: any) {
      setBookError(err?.message || 'حدث خطأ أثناء تفكيك الكتاب بصرياً.');
    } finally {
      setBookRunning(false);
    }
  };

  const handleStartSolutionsIngestion = async () => {
    if (!textbookId) {
      setSolError('يرجى اختيار الكتاب أولاً.');
      return;
    }
    if (!solutionFiles.length && !selectedSolLibraryFileId) {
      setSolError('يرجى اختيار ملف PDF/صور للحلول أو تحديد ملف مرفوع مسبقاً من المكتبة.');
      return;
    }

    setSolRunning(true);
    setSolError(null);
    setSolSummary(null);
    setSolMatches([]);
    setSolProgress('جاري تجهيز ملف الحلول...');

    const aggSummary = {
      solutionsExtracted: 0,
      matchedCount: 0,
      createdExtraExercises: 0,
      verifiedCount: 0,
      flaggedCount: 0,
      pendingCount: 0,
    };
    const allMatches: SolutionIngestMatchItem[] = [];

    const processRenderedPages = async (
      renderedPages: RenderedPagePayload[],
      meta: { fileId: string | null; storageKey: string | null; fileName: string }
    ) => {
      for (let i = 0; i < renderedPages.length; i += 2) {
        const slice = renderedPages.slice(i, i + 2);
        setSolProgress(`جاري تفكيك ومطابقة الحلول (صفحات ${slice.map((p) => p.pageNumber).join('، ')})...`);
        const res = await ingestSolutionsBatch({
          textbookId,
          unitId: targetUnitId || null,
          fileId: meta.fileId,
          storageKey: meta.storageKey,
          sourceStorageKey: meta.storageKey,
          sourceFileName: meta.fileName,
          pageStart: slice[0]?.pageNumber,
          pageEnd: slice[slice.length - 1]?.pageNumber,
          pages: slice,
        });

        aggSummary.solutionsExtracted += res.summary.solutionsExtracted;
        aggSummary.matchedCount += res.summary.matchedCount;
        aggSummary.createdExtraExercises += res.summary.createdExtraExercises;
        aggSummary.verifiedCount += res.summary.verifiedCount;
        aggSummary.flaggedCount += res.summary.flaggedCount;
        aggSummary.pendingCount += res.summary.pendingCount;
        allMatches.push(...(res.results || []));
      }
    };

    try {
      if (selectedSolLibraryFileId && !solutionFiles.length) {
        const signed = await fetchSignedPreviewUrlByFileId(selectedSolLibraryFileId);
        const doc = await pdfjsLib.getDocument({
          url: signed.url,
          cMapUrl: PDFJS_CMAP_URL,
          cMapPacked: true,
        }).promise;
        const limit = Math.min(doc.numPages, 12);
        const renderedPages: RenderedPagePayload[] = [];
        for (let pageNum = 1; pageNum <= limit; pageNum++) {
          setSolProgress(`جاري تصيير صفحة الحلول ${pageNum} من ${limit}...`);
          const page = await doc.getPage(pageNum);
          const img = await renderPdfPageToOptimizedImage(page, {
            targetScale: 1.5,
            maxDimensionPx: 1450,
            jpegQuality: 0.85,
          });
          renderedPages.push({
            pageNumber: pageNum,
            mimeType: img.mimeType,
            dataBase64: img.dataUrl,
          });
        }
        await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
        await processRenderedPages(renderedPages, {
          fileId: selectedSolLibraryFileId,
          storageKey: signed.storageKey || null,
          fileName: signed.fileName || 'library-solutions.pdf',
        });
      }

      for (const file of solutionFiles) {
        const uploaded = await uploadStudioFile({
          file,
          textbookId,
          subjectName: selectedSubject?.title || 'الرياضيات (السادس العلمي)',
          category: 'solutions',
          onProgress: (prog) => setSolProgress(`${file.name}: ${prog.stageLabel} (${prog.percent}%)`),
        });
        void loadLibraryPdfs();

        const renderedPages: RenderedPagePayload[] = [];
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          const buf = await file.arrayBuffer();
          const doc = await pdfjsLib.getDocument({
            data: buf,
            cMapUrl: PDFJS_CMAP_URL,
            cMapPacked: true,
          }).promise;
          const limit = Math.min(doc.numPages, 12);
          for (let pageNum = 1; pageNum <= limit; pageNum++) {
            setSolProgress(`جاري تصيير صفحة الحلول ${pageNum} من ${limit}...`);
            const page = await doc.getPage(pageNum);
            const img = await renderPdfPageToOptimizedImage(page, {
              targetScale: 1.5,
              maxDimensionPx: 1450,
              jpegQuality: 0.85,
            });
            renderedPages.push({
              pageNumber: pageNum,
              mimeType: img.mimeType,
              dataBase64: img.dataUrl,
            });
          }
          await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
        } else {
          const dataUrl = await fileToDataUrl(file);
          const mime =
            file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
          renderedPages.push({
            pageNumber: renderedPages.length + 1,
            mimeType: mime,
            dataBase64: dataUrl,
          });
        }

        await processRenderedPages(renderedPages, {
          fileId: uploaded.fileId,
          storageKey: uploaded.storageKey,
          fileName: file.name,
        });
      }

      setSolSummary(aggSummary);
      setSolMatches(allMatches);
      setSolProgress('اكتملت عملية التفكيك والمطابقة التلقائية والفحص الرمزي.');
    } catch (err: any) {
      setSolError(err?.message || 'تعذر تفكيك ومطابقة ملف الحلول.');
    } finally {
      setSolRunning(false);
    }
  };

  const handleEntityCreated = async (kind: AddEntityKind, created: any) => {
    await loadCatalog(true);
    const id = created?.id;
    if (!id) return;
    if (kind === 'stage') {
      setStageId(id);
      setGradeId('');
      setSubjectId('');
      setTextbookId('');
    } else if (kind === 'grade') {
      setGradeId(id);
      setSubjectId('');
      setTextbookId('');
    } else if (kind === 'subject') {
      setSubjectId(id);
      setTextbookId('');
    } else if (kind === 'textbook') {
      setTextbookId(id);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7FC] p-4 font-tajawal text-[#1F1B30] sm:p-6 lg:p-8">
      <div className="mx-auto max-w-[1400px] space-y-6">
        {/* Header */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#6E63A8]">مِعيار · بوابة الرؤية الحاسوبية والتحقق الرمزي</p>
            <h1 className="mt-0.5 font-cairo text-2xl font-bold text-[#231B42] sm:text-3xl">
              استوديو استيعاب المناهج والتدقيق البصري
            </h1>
          </div>

          {textbookId ? (
            <Link
              to={`/curriculum/textbooks/${encodeURIComponent(textbookId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#4D3C82] hover:bg-[#FAF9FE]"
            >
              <span>معاينة صفحة الكتاب للطالب</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </header>

        {/* Cascading Selector Bar: Stage -> Grade -> Subject -> Textbook */}
        <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)] sm:p-5 space-y-4">
          {!loadingCatalog && (stages.length === 0 || !hasAnyTextbooksInCatalog) ? (
            <div className="flex flex-col gap-3 rounded-xl border border-[#EED3A7] bg-[#FDF6EB] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-sm text-[#5C3408]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B9721B]" />
                <div>
                  <p className="font-bold">جداول الهيكل المنهجي في Supabase فارغة حالياً</p>
                  <p className="mt-0.5 text-xs text-[#7A4A12]">
                    اضغط الزر التالي لتهيئة المرحلة الإعدادية، الصف السادس العلمي، مادة الرياضيات، وكتاب الطبعة الثالثة عشرة تلقائياً.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={seedingDefault}
                onClick={() => void handleSeedDefaultCurriculum()}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#3E306B] disabled:opacity-60"
              >
                {seedingDefault ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#F0B775]" />
                )}
                <span>تهيئة المنهج العراقي الافتراضي</span>
              </button>
            </div>
          ) : null}

          {seedFeedback ? (
            <div
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                seedFeedback.type === 'success'
                  ? 'border-[#CFE7DA] bg-[#EFF8F3] text-[#1C5D3B]'
                  : 'border-[#E8C5BF] bg-[#FDF2F0] text-[#9A3C2E]'
              }`}
            >
              {seedFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{seedFeedback.text}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Stage */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#5E5875]">المرحلة</label>
                <button
                  type="button"
                  onClick={() => setAddModalKind('stage')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#4D3C82] hover:underline"
                >
                  <Plus className="h-3 w-3" /> إضافة
                </button>
              </div>
              <select
                value={stageId}
                disabled={loadingCatalog}
                onChange={(e) => {
                  setStageId(e.target.value);
                  setGradeId('');
                  setSubjectId('');
                  setTextbookId('');
                }}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              >
                <option value="">اختر المرحلة</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Grade */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#5E5875]">الصف</label>
                <button
                  type="button"
                  disabled={!stageId}
                  onClick={() => setAddModalKind('grade')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#4D3C82] hover:underline disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" /> إضافة
                </button>
              </div>
              <select
                value={gradeId}
                disabled={!stageId}
                onChange={(e) => {
                  setGradeId(e.target.value);
                  setSubjectId('');
                  setTextbookId('');
                }}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-50"
              >
                <option value="">اختر الصف</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Subject */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#5E5875]">المادة</label>
                <button
                  type="button"
                  onClick={() => setAddModalKind('subject')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#4D3C82] hover:underline"
                >
                  <Plus className="h-3 w-3" /> إضافة
                </button>
              </div>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTextbookId('');
                }}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              >
                <option value="">اختر المادة</option>
                {subjects.map((subj) => (
                  <option key={subj.id} value={subj.id}>
                    {subj.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Textbook */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#5E5875]">الكتاب</label>
                <button
                  type="button"
                  disabled={!subjectId}
                  onClick={() => setAddModalKind('textbook')}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#4D3C82] hover:underline disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" /> إضافة
                </button>
              </div>
              <select
                value={textbookId}
                disabled={!subjectId}
                onChange={(e) => setTextbookId(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-50"
              >
                <option value="">اختر الكتاب</option>
                {textbooks.map((tb) => (
                  <option key={tb.id} value={tb.id}>
                    {tb.title} {tb.edition_year ? `(${tb.edition_year})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* 3 Main Tabs */}
        <nav className="flex flex-wrap gap-2 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-1.5">
          {[
            { id: 'textbook' as const, label: 'رفع الكتاب وهيكلة الفهرس', icon: BookOpen },
            { id: 'solutions' as const, label: 'رفع ملف الحلول والمطابقة التلقائية', icon: FileCheck2 },
            { id: 'audit' as const, label: 'بوابة التدقيق والاعتماد', icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex flex-1 min-w-[200px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-[#4D3C82] text-white'
                    : 'text-[#5E5875] hover:bg-[#F8F7FC] hover:text-[#231B42]'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-[#F0B775]' : 'text-[#8B85C9]'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Textbook Vision-OCR Extraction */}
        {activeTab === 'textbook' ? (
          <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)]">
            <div className="mb-5">
              <h2 className="font-cairo text-lg font-bold text-[#231B42]">
                استخراج الفهرس والتمارين بصرياً (Vision-OCR)
              </h2>
              <p className="mt-1 text-sm text-[#5E5875]">
                تُصوَّر كل صفحة كصورة عالية الدقة وتُرسل إلى محرك الرؤية Gemini للحفاظ التام على الرموز مثل 27i والكسور والجذور.
              </p>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#D3CCE6] bg-[#FAF9FE] px-6 py-10 text-center transition-colors hover:border-[#8B85C9] hover:bg-[#F4F1FA]">
              <FileUp className="mb-2.5 h-8 w-8 text-[#4D3C82]" />
              <span className="font-cairo text-sm font-bold text-[#231B42]">
                {bookFile ? bookFile.name : 'اسحب ملف PDF للكتاب هنا أو اضغط للاختيار (حتى 50MB)'}
              </span>
              <span className="mt-1 text-xs text-[#6B6682]">
                {bookTotalPages > 0
                  ? `تم اكتشاف ${bookTotalPages} صفحة داخل الملف`
                  : 'يُرفع مباشرةً من الحاسبة إلى Supabase Storage ويُحفظ تلقائياً في المكتبة'}
              </span>
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                onChange={(e) => void handleBookFileSelected(e.target.files?.[0] || null)}
              />
            </label>

            <div className="mt-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#4A4561]">
                  أو اختر ملفاً مرفوعاً مسبقاً من المكتبة (دون إعادة الرفع)
                </label>
                <button
                  type="button"
                  onClick={() => void loadLibraryPdfs()}
                  disabled={loadingLibrary}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4D3C82] hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingLibrary ? 'animate-spin' : ''}`} />
                  <span>تحديث المكتبة</span>
                </button>
              </div>
              <select
                value={selectedBookLibraryFileId}
                onChange={(e) => void handleBookLibrarySelected(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              >
                <option value="">
                  {libraryPdfs.length > 0
                    ? '-- اختر ملف PDF من مكتبة الملفات --'
                    : '-- لا توجد ملفات PDF مرفوعة في المكتبة بعد --'}
                </option>
                {libraryPdfs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title} ({f.original_filename})
                  </option>
                ))}
              </select>
            </div>

            {!bookRunning && bookMissingReasons.length > 0 ? (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#EED3A7] bg-[#FDF6EB] px-3.5 py-2.5 text-xs font-semibold text-[#5C3408]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B9721B]" />
                <span>لبدء التفكيك البصري: {bookMissingReasons.join(' · ')}</span>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A4561]">من صفحة</label>
                <input
                  type="number"
                  min={1}
                  max={bookTotalPages || 999}
                  value={pageStart}
                  onChange={(e) => setPageStart(Math.max(1, Number(e.target.value || 1)))}
                  className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A4561]">إلى صفحة</label>
                <input
                  type="number"
                  min={pageStart}
                  max={bookTotalPages || 999}
                  value={pageEnd}
                  onChange={(e) => setPageEnd(Math.max(pageStart, Number(e.target.value || pageStart)))}
                  className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={bookRunning || bookMissingReasons.length > 0}
                  onClick={() => void handleStartTextbookIngestion()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4D3C82] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3E306B] disabled:opacity-50"
                >
                  {bookRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ScanText className="h-4 w-4 text-[#F0B775]" />
                  )}
                  <span>بدء التفكيك البصري الذكي</span>
                </button>
              </div>
            </div>

            {bookRunning || bookProgressPct > 0 ? (
              <div className="mt-5 space-y-2 rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-[#4D3C82]">
                  <span>{bookProgress}</span>
                  <span className="tabular-nums">{bookProgressPct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#ECEAF4]">
                  <div
                    className="h-full rounded-full bg-[#4D3C82] transition-all duration-300"
                    style={{ width: `${bookProgressPct}%` }}
                  />
                </div>
              </div>
            ) : null}

            {bookError ? (
              <p className="mt-4 rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] px-4 py-3 text-sm text-[#9A3C2E]">
                {bookError}
              </p>
            ) : null}

            {bookSummary ? (
              <div className="mt-5 rounded-2xl border border-[#CFE7DA] bg-[#EFF8F3] p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[#1C5D3B]">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>تمت هيكلة الكتاب بنجاح</span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4 tabular-nums">
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-xl font-bold text-[#231B42]">
                      {bookSummary.insertedUnits}
                    </span>
                    <span className="text-xs text-[#6B6682]">فصول / دروس</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-xl font-bold text-[#231B42]">
                      {bookSummary.insertedSets}
                    </span>
                    <span className="text-xs text-[#6B6682]">مجموعات تمارين</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-xl font-bold text-[#231B42]">
                      {bookSummary.insertedExercises}
                    </span>
                    <span className="text-xs text-[#6B6682]">تمارين</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-xl font-bold text-[#231B42]">
                      {bookSummary.insertedChunks}
                    </span>
                    <span className="text-xs text-[#6B6682]">مقاطع للمراجعة</span>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Tab 2: Solutions Upload & Auto-Matcher */}
        {activeTab === 'solutions' ? (
          <section className="rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-6 shadow-[0_2px_12px_-4px_rgba(77,60,130,0.05)]">
            <div className="mb-5">
              <h2 className="font-cairo text-lg font-bold text-[#231B42]">
                رفع ملف الحلول والملازم والمطابقة التلقائية مع CAS
              </h2>
              <p className="mt-1 text-sm text-[#5E5875]">
                يفكّك النظام كل حل إلى خطوات ويطابقه تلقائياً مع تمارين الكتاب ثم يفحصه عبر محرك SymPy الرمزي.
              </p>
            </div>

            <div className="mb-4 max-w-md">
              <label className="mb-1 block text-xs font-semibold text-[#4A4561]">
                الفصل المستهدف (اختياري لتحسين دقة المطابقة)
              </label>
              <select
                value={targetUnitId}
                onChange={(e) => setTargetUnitId(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm"
              >
                <option value="">جميع فصول الكتاب</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unit_code ? `[${u.unit_code}] ` : ''}
                    {u.title}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#D3CCE6] bg-[#FAF9FE] px-6 py-10 text-center transition-colors hover:border-[#8B85C9] hover:bg-[#F4F1FA]">
              <Upload className="mb-2.5 h-8 w-8 text-[#4D3C82]" />
              <span className="font-cairo text-sm font-bold text-[#231B42]">
                {solutionFiles.length > 0
                  ? `تم اختيار ${solutionFiles.length} ملف(ات)`
                  : 'اسحب ملف PDF للحلول أو صوراً (JPEG / PNG / WebP)'}
              </span>
              <span className="mt-1 text-xs text-[#6B6682]">
                يمكنك رفع أجوبة وزارية مصورة أو ملازم مدرسين كاملة
              </span>
              <input
                type="file"
                multiple
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setSolutionFiles(files);
                  if (files.length) setSelectedSolLibraryFileId('');
                }}
              />
            </label>

            <div className="mt-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#4A4561]">
                  أو اختر ملفاً مرفوعاً مسبقاً من المكتبة (دون إعادة الرفع)
                </label>
                <button
                  type="button"
                  onClick={() => void loadLibraryPdfs()}
                  disabled={loadingLibrary}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4D3C82] hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingLibrary ? 'animate-spin' : ''}`} />
                  <span>تحديث المكتبة</span>
                </button>
              </div>
              <select
                value={selectedSolLibraryFileId}
                onChange={(e) => {
                  setSelectedSolLibraryFileId(e.target.value);
                  if (e.target.value) setSolutionFiles([]);
                }}
                className="w-full rounded-xl border border-[#E5E3F0] bg-[#F8F7FC] px-3 py-2 text-sm text-[#1F1B30] focus:border-[#8B85C9] focus:bg-[#FFFFFF] focus:outline-none"
              >
                <option value="">
                  {libraryPdfs.length > 0
                    ? '-- اختر ملف PDF من مكتبة الملفات --'
                    : '-- لا توجد ملفات PDF مرفوعة في المكتبة بعد --'}
                </option>
                {libraryPdfs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title} ({f.original_filename})
                  </option>
                ))}
              </select>
            </div>

            {!solRunning && solMissingReasons.length > 0 ? (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#EED3A7] bg-[#FDF6EB] px-3.5 py-2.5 text-xs font-semibold text-[#5C3408]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B9721B]" />
                <span>لبدء مطابقة الحلول: {solMissingReasons.join(' · ')}</span>
              </div>
            ) : null}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                disabled={solRunning || solMissingReasons.length > 0}
                onClick={() => void handleStartSolutionsIngestion()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3E306B] disabled:opacity-50"
              >
                {solRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#F0B775]" />
                )}
                <span>تفكيك ومطابقة الحلول تلقائياً</span>
              </button>
            </div>

            {solRunning ? (
              <p className="mt-4 rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] px-4 py-3 text-xs font-semibold text-[#4D3C82]">
                {solProgress}
              </p>
            ) : null}

            {solError ? (
              <p className="mt-4 rounded-xl border border-[#E8C5BF] bg-[#FDF2F0] px-4 py-3 text-sm text-[#9A3C2E]">
                {solError}
              </p>
            ) : null}

            {solSummary ? (
              <div className="mt-5 space-y-4 rounded-2xl border border-[#E5E3F0] bg-[#FAF9FE] p-5">
                <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-5 tabular-nums">
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-lg font-bold text-[#231B42]">
                      {solSummary.solutionsExtracted}
                    </span>
                    <span className="text-[11px] text-[#6B6682]">حلول مفكّكة</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-lg font-bold text-[#4D3C82]">
                      {solSummary.matchedCount}
                    </span>
                    <span className="text-[11px] text-[#6B6682]">مطابق لتمرين</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-lg font-bold text-[#5C3408]">
                      {solSummary.createdExtraExercises}
                    </span>
                    <span className="text-[11px] text-[#6B6682]">أسئلة وزارية مضافة</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-lg font-bold text-[#1C5D3B]">
                      {solSummary.verifiedCount}
                    </span>
                    <span className="text-[11px] text-[#6B6682]">اجتاز CAS</span>
                  </div>
                  <div className="rounded-xl bg-[#FFFFFF] p-3">
                    <span className="block font-cairo text-lg font-bold text-[#9A3C2E]">
                      {solSummary.flaggedCount}
                    </span>
                    <span className="text-[11px] text-[#6B6682]">مُعلّم للمراجعة</span>
                  </div>
                </div>

                {solMatches.length > 0 ? (
                  <ul className="space-y-2 text-xs">
                    {solMatches.map((m) => (
                      <li
                        key={m.solutionId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E3F0] bg-[#FFFFFF] px-3.5 py-2.5"
                      >
                        <div>
                          <span className="font-semibold text-[#231B42]">{m.methodTitleAr}</span>
                          <span className="mx-2 text-[#B5AECB]">·</span>
                          <span className="text-[#5E5875]">{m.matchReason}</span>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            m.verificationStatus === 'flagged'
                              ? 'bg-[#FDF2F0] text-[#9A3C2E]'
                              : m.verificationStatus === 'verified'
                                ? 'bg-[#EFF8F3] text-[#1C5D3B]'
                                : 'bg-[#FDF6EB] text-[#5C3408]'
                          }`}
                        >
                          {m.verificationStatus === 'flagged'
                            ? 'مُعلّم للمراجعة'
                            : m.verificationStatus === 'verified'
                              ? 'اجتاز CAS ✓'
                              : 'بانتظار الاعتماد'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <button
                  type="button"
                  onClick={() => setActiveTab('audit')}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3E306B]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>فتح بوابة التدقيق والاعتماد الآن</span>
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Tab 3: Side-by-Side Audit Queue */}
        {activeTab === 'audit' ? <StudioAuditTab textbookId={textbookId} /> : null}
      </div>

      {/* Inline "+ إضافة" Modal */}
      {addModalKind ? (
        <StudioAddEntityModal
          kind={addModalKind}
          stageId={stageId}
          gradeId={gradeId}
          gradeName={selectedGrade?.name}
          subjectId={subjectId}
          onClose={() => setAddModalKind(null)}
          onCreated={(k, created) => void handleEntityCreated(k, created)}
        />
      ) : null}
    </div>
  );
}
