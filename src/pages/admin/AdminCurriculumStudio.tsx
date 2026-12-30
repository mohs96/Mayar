import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { getAuthHeaders, parseJsonResponse } from '../../lib/api';
import type { OpenedLocalPdf } from '../../lib/browserPdfSlicer';

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { StudioEvolutionTab } from '../../components/admin/StudioEvolutionTab';
import { useAuthStore } from '../../store/authStore';
import {
  fetchCurriculumCatalog,
  fetchTextbookTree,
} from '../../services/universalCurriculumService';
import {
  createHybridChapter,
  deleteHybridItem,
  fetchHybridReview,
  generateHybridChapterSummary,
  HybridApiError,
  probeHybridGeminiHealth,
  publishHybridChapter,
  submitHybridBatch,
  updateHybridItem,
} from '../../services/hybridIngestionService';
import type {
  CurriculumCatalogResponse,
  TextbookUnitTreeNode,
} from '../../../shared/curriculumTypes';
import type {
  GeminiAttemptDiagnostic,
  GeminiHealthResponse,
  HybridReviewResponse,
  QuizletExerciseItem,
  SmartDifficulty,
  SmartFileType,
  SmartIngestCounts,
  SmartPurposeTrack,
  SmartSaveStatus,
} from '../../../shared/smartCurriculumTypes';

type StudioTab = 'ingest' | 'review' | 'publish' | 'evolution';
type BatchStatus = 'pending' | 'running' | 'done' | 'failed';
type ReviewCategoryFilter =
  | 'all'
  | 'explanation'
  | 'homework'
  | 'exam'
  | 'ministerial'
  | 'chunks'
  | 'mistakes'
  | 'flashcards';

interface BatchPlanItem {
  id: string;
  pages: number[];
  status: BatchStatus;
  modelUsed?: string;
  detectedFileType?: SmartFileType;
  bytes?: number;
  errorMessage?: string;
  errorCode?: string;
  errorDetail?: string;
  attemptedModels?: GeminiAttemptDiagnostic[];
}

interface StructuredErrorState {
  code?: string;
  message: string;
  detail?: string;
  attemptedModels?: GeminiAttemptDiagnostic[];
}

const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const LEGACY_DOC_MIME_TYPE = 'application/msword';
const MAX_LOCAL_DOCX_BYTES = 4 * 1024 * 1024;
const MIN_MEANINGFUL_TEXT_CHARS = 20;

function countNonWhitespaceChars(text: string): number {
  return String(text || '').replace(/\s+/g, '').length;
}

function readFileAsRawBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf('base64,');
      resolve(idx >= 0 ? result.slice(idx + 7) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المرفق.'));
    reader.readAsDataURL(file);
  });
}

const INITIAL_COUNTS: SmartIngestCounts = {
  chaptersCreated: 0,
  lessonsCreated: 0,
  explanationBlocks: 0,
  explanationQuestions: 0,
  homeworkQuestions: 0,
  examQuestions: 0,
  ministerialQuestions: 0,
  solutionsCreated: 0,
  commonMistakesExtracted: 0,
  flashcardsCreated: 0,
};

function mergeCounts(a: SmartIngestCounts, b: SmartIngestCounts): SmartIngestCounts {
  return {
    chaptersCreated: a.chaptersCreated + b.chaptersCreated,
    lessonsCreated: a.lessonsCreated + b.lessonsCreated,
    explanationBlocks: a.explanationBlocks + b.explanationBlocks,
    explanationQuestions: a.explanationQuestions + b.explanationQuestions,
    homeworkQuestions: a.homeworkQuestions + b.homeworkQuestions,
    examQuestions: a.examQuestions + b.examQuestions,
    ministerialQuestions: a.ministerialQuestions + b.ministerialQuestions,
    solutionsCreated: a.solutionsCreated + b.solutionsCreated,
    commonMistakesExtracted: a.commonMistakesExtracted + b.commonMistakesExtracted,
    flashcardsCreated: a.flashcardsCreated + b.flashcardsCreated,
  };
}

export function AdminCurriculumStudio() {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const [activeTab, setActiveTab] = useState<StudioTab>('ingest');

  // Catalog & hierarchy
  const [catalog, setCatalog] = useState<CurriculumCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [seedingDefault, setSeedingDefault] = useState(false);
  const [textbookId, setTextbookId] = useState('');
  const [unitsTree, setUnitsTree] = useState<TextbookUnitTreeNode[]>([]);
  const [chapterUnitId, setChapterUnitId] = useState<string>('auto');

  // Gemini health probe
  const [health, setHealth] = useState<GeminiHealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [showHealthDetails, setShowHealthDetails] = useState(false);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  // Add Chapter Modal
  const [showAddChapter, setShowAddChapter] = useState(false);
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newChapterCode, setNewChapterCode] = useState('');
  const [creatingChapter, setCreatingChapter] = useState(false);

  // Tab 1: Zero-storage PDF/DOCX extractor & batch runner
  const openedPdfRef = useRef<OpenedLocalPdf | null>(null);
  const localDocxFileRef = useRef<File | null>(null);
  const [localFileKind, setLocalFileKind] = useState<'pdf' | 'docx' | null>(null);
  const [localFileName, setLocalFileName] = useState('');
  const [localFileSize, setLocalFileSize] = useState(0);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pageStart, setPageStart] = useState(1);
  const [pageEnd, setPageEnd] = useState(4);
  const [batchSize, setBatchSize] = useState<1 | 2>(2);
  const [fileHint, setFileHint] = useState<'auto' | 'textbook' | 'ministerial'>('auto');
  const [saveStatus, setSaveStatus] = useState<SmartSaveStatus>('draft');
  const [telegramUrl, setTelegramUrl] = useState('');

  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const pauseRef = useRef(false);
  const stopRef = useRef(false);
  const currentJobIdRef = useRef<string | null>(null);

  const [batches, setBatches] = useState<BatchPlanItem[]>([]);
  const [sessionCounts, setSessionCounts] = useState<SmartIngestCounts>(INITIAL_COUNTS);
  const [sessionDetectedType, setSessionDetectedType] = useState<SmartFileType | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [lastError, setLastError] = useState<StructuredErrorState | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Session thumbnails (zero cloud storage — strictly in browser RAM for side-by-side review)
  const [pageThumbnails, setPageThumbnails] = useState<Record<number, string>>({});

  // Tab 2: Review & side-by-side edit
  const [reviewData, setReviewData] = useState<HybridReviewResponse | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'all' | 'draft' | 'published'>('all');
  const [reviewCategoryFilter, setReviewCategoryFilter] = useState<ReviewCategoryFilter>('all');
  const [reviewLessonFilter, setReviewLessonFilter] = useState<string>('all');
  const [reanalyzingPage, setReanalyzingPage] = useState<number | null>(null);

  // Editing modal/panel state
  const [editingKind, setEditingKind] = useState<'chunk' | 'exercise' | 'flashcard' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, any>>({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Tab 3: Summary & publish
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [publishingChapter, setPublishingChapter] = useState(false);
  const [summaryMarkdown, setSummaryMarkdown] = useState('');
  const [summaryModelUsed, setSummaryModelUsed] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  };

  // Flatten all textbooks from catalog for clean selector
  const allTextbooks = useMemo(() => {
    if (!catalog) return [];
    const list: Array<{ id: string; title: string; subtitle: string }> = [];
    for (const stage of catalog.stages || []) {
      for (const grade of stage.grades || []) {
        for (const subject of grade.subjects || []) {
          for (const tb of subject.textbooks || []) {
            list.push({
              id: tb.id,
              title: tb.title,
              subtitle: `${grade.name} • ${subject.title}`,
            });
          }
        }
      }
    }
    return list;
  }, [catalog]);

  const chapters = useMemo(
    () => unitsTree.filter((u) => u.unit_type === 'chapter' || !u.parent_unit_id),
    [unitsTree]
  );

  const loadCatalog = async (autoSelect = true) => {
    setLoadingCatalog(true);
    try {
      const data = await fetchCurriculumCatalog();
      setCatalog(data);
      if (autoSelect && !textbookId) {
        const flat: string[] = [];
        let preferred = '';
        for (const s of data.stages || []) {
          for (const g of s.grades || []) {
            for (const subj of g.subjects || []) {
              for (const tb of subj.textbooks || []) {
                flat.push(tb.id);
                if (
                  tb.id === 'textbook-math-6th-sci-2025-ed13' ||
                  (!preferred && (tb.title.includes('رياضيات') || subj.title.includes('رياضيات')))
                ) {
                  preferred = tb.id;
                }
              }
            }
          }
        }
        const chosen = preferred || flat[0] || '';
        if (chosen) setTextbookId(chosen);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر تحميل قائمة الكتب الدراسية.');
    } finally {
      setLoadingCatalog(false);
    }
  };

  const loadUnits = async (tbId: string) => {
    if (!tbId) {
      setUnitsTree([]);
      return;
    }
    try {
      const tree = await fetchTextbookTree(tbId);
      setUnitsTree(tree.units || []);
    } catch {
      setUnitsTree([]);
    }
  };

  const runHealthProbe = async () => {
    setCheckingHealth(true);
    try {
      const result = await probeHybridGeminiHealth();
      setHealth(result);
    } catch (err: any) {
      setHealth({
        ok: false,
        activeModel: null,
        availableModels: [],
        errorCode: err?.code || 'NETWORK_ERROR',
        error: err?.message || 'تعذر الوصول إلى نقطة فحص اتصال Gemini على الخادم.',
        detail: err?.detail || undefined,
        attemptedModels: Array.isArray(err?.attemptedModels) ? err.attemptedModels : [],
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  const loadReview = async (chId = chapterUnitId, tbId = textbookId) => {
    if (!tbId) return;
    setLoadingReview(true);
    try {
      const data = await fetchHybridReview(chId || 'auto', tbId);
      setReviewData(data);
      if (data.chapterSummary) setSummaryMarkdown(data.chapterSummary);
      if (data.telegramUrl && !telegramUrl) setTelegramUrl(data.telegramUrl);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر تحميل بيانات مراجعة الفصل.');
    } finally {
      setLoadingReview(false);
    }
  };

  useEffect(() => {
    loadCatalog(true);
    runHealthProbe();
    return () => {
      openedPdfRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    if (textbookId) {
      loadUnits(textbookId);
      setChapterUnitId('auto');
      setReviewData(null);
    }
  }, [textbookId]);

  useEffect(() => {
    if ((activeTab === 'review' || activeTab === 'publish') && textbookId) {
      loadReview(chapterUnitId, textbookId);
    }
  }, [activeTab, chapterUnitId, textbookId]);

  const handleSeedDefault = async () => {
    setSeedingDefault(true);
    try {
      const res = await fetch('/api/curriculum/seed-default', {
        method: 'POST',
        headers: await getAuthHeaders(),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) throw new Error(data?.error || 'تعذر تهيئة المنهج العراقي الافتراضي.');
      showToast('success', 'تمت تهيئة كتاب الرياضيات (السادس العلمي) بنجاح.');
      await loadCatalog(true);
    } catch (err: any) {
      showToast('error', err?.message || 'فشلت التهيئة الافتراضية.');
    } finally {
      setSeedingDefault(false);
    }
  };

  const handleCreateChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textbookId || !newChapterTitle.trim()) return;
    setCreatingChapter(true);
    try {
      const res = await createHybridChapter({
        textbookId,
        title: newChapterTitle.trim(),
        unitCode: newChapterCode.trim() || undefined,
      });
      await loadUnits(textbookId);
      setChapterUnitId(res.chapter.id);
      setNewChapterTitle('');
      setNewChapterCode('');
      setShowAddChapter(false);
      showToast('success', `تم إنشاء الفصل "${res.chapter.title}" بنجاح.`);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر إنشاء الفصل الجديد.');
    } finally {
      setCreatingChapter(false);
    }
  };

  const handleSelectLocalPdf = async (file: File | null) => {
    if (!file) return;
    setLastError(null);

    const lowerName = file.name.toLowerCase();
    const lowerMime = (file.type || '').toLowerCase();

    if (lowerMime === LEGACY_DOC_MIME_TYPE || (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx'))) {
      await openedPdfRef.current?.destroy();
      openedPdfRef.current = null;
      localDocxFileRef.current = null;
      setLocalFileKind(null);
      setLocalFileName('');
      setLocalFileSize(0);
      setPdfPageCount(0);
      setLastError({
        code: 'AI_DOC_LEGACY_UNSUPPORTED',
        message: 'صيغة Word القديمة (.doc) غير مدعومة؛ يرجى حفظ الملف بصيغة .docx أو .pdf ثم إعادة الرفع.',
        detail: 'Legacy binary .doc format is unsupported; please save as .docx.',
      });
      setStatusMessage('');
      return;
    }

    const isDocx = lowerMime === DOCX_MIME_TYPE || lowerName.endsWith('.docx');
    if (isDocx) {
      await openedPdfRef.current?.destroy();
      openedPdfRef.current = null;
      if (file.size > MAX_LOCAL_DOCX_BYTES) {
        localDocxFileRef.current = null;
        setLocalFileKind(null);
        setLocalFileName('');
        setLocalFileSize(0);
        setPdfPageCount(0);
        setLastError({
          code: 'AI_DOCUMENT_TOO_LARGE',
          message: 'حجم ملف Word (.docx) يتجاوز الحد الأقصى للرفع المباشر (4 MB). يرجى تقسيم الملف أو تصديره إلى PDF نصي.',
          detail: `DOCX file size ${file.size} exceeds ${MAX_LOCAL_DOCX_BYTES} bytes.`,
        });
        setStatusMessage('');
        return;
      }
      localDocxFileRef.current = file;
      setLocalFileKind('docx');
      setLocalFileName(file.name);
      setLocalFileSize(file.size);
      setPdfPageCount(1);
      setPageStart(1);
      setPageEnd(1);
      setBatches([]);
      setPageThumbnails({});
      currentJobIdRef.current = null;
      setStatusMessage('ملف Word (.docx) جاهز لاستخراج النص المباشر وإرساله إلى الذكاء الاصطناعي.');
      return;
    }

    try {
      await openedPdfRef.current?.destroy();
      localDocxFileRef.current = null;
      setStatusMessage('جارٍ قراءة ملف PDF محلياً في المتصفح (بدون رفع سحابي)...');
      const { openLocalPdfForSlicing } = await import('../../lib/browserPdfSlicer');
      const opened = await openLocalPdfForSlicing(file);
      openedPdfRef.current = opened;
      setLocalFileKind('pdf');
      setLocalFileName(opened.fileName);
      setLocalFileSize(opened.fileSizeBytes);
      setPdfPageCount(opened.pageCount);
      setPageStart(1);
      setPageEnd(Math.min(opened.pageCount, 8));
      setBatches([]);
      setPageThumbnails({});
      currentJobIdRef.current = null;
      setStatusMessage(`جاهز لاستخراج النص محلياً من ${opened.pageCount} صفحة على جهازك.`);
    } catch (err: any) {
      localDocxFileRef.current = null;
      setLocalFileKind(null);
      setLastError({
        code: 'PDF_OPEN_ERROR',
        message: 'تعذر فتح ملف PDF محلياً. تأكد من أن الملف سليم وغير محمي بكلمة مرور.',
        detail: err?.message,
      });
      setStatusMessage('');
    }
  };

  const buildBatchPlan = (start: number, end: number, size: 1 | 2): BatchPlanItem[] => {
    const safeStart = Math.max(1, Math.min(start, pdfPageCount));
    const safeEnd = Math.max(safeStart, Math.min(end, pdfPageCount));
    const plan: BatchPlanItem[] = [];
    for (let p = safeStart; p <= safeEnd; p += size) {
      const pages: number[] = [];
      for (let i = 0; i < size && p + i <= safeEnd; i++) {
        pages.push(p + i);
      }
      plan.push({
        id: `b-${pages.join('-')}`,
        pages,
        status: 'pending',
      });
    }
    return plan;
  };

  const executeBatchList = async (plan: BatchPlanItem[], retryFailedOnly = false) => {
    const opened = openedPdfRef.current;
    const docxFile = localDocxFileRef.current;
    const isDocxMode = localFileKind === 'docx' && Boolean(docxFile);

    if ((!opened && !isDocxMode) || !textbookId) {
      showToast('error', 'اختر الكتاب الدراسي وملف PDF أو Word (.docx) محلي أولاً.');
      return;
    }

    const canUseVisionFallback = health?.provider === 'gemini';
    const providerLabel =
      health?.provider === 'groq' ? 'Groq' : health?.provider === 'gemini' ? 'Gemini' : 'الذكاء الاصطناعي';

    stopRef.current = false;
    pauseRef.current = false;
    setIsPaused(false);
    setIsRunning(true);
    setLastError(null);
    if (!retryFailedOnly) {
      setSessionCounts(INITIAL_COUNTS);
      setSessionDetectedType(null);
      currentJobIdRef.current = null;
    }

    let workingPlan = [...plan];
    setBatches(workingPlan);

    for (let i = 0; i < workingPlan.length; i++) {
      if (stopRef.current) {
        setStatusMessage('تم إيقاف المعالجة بناءً على طلبك. العناصر المكتملة محفوظة بأمان.');
        break;
      }

      while (pauseRef.current && !stopRef.current) {
        setStatusMessage('المعالجة متوقفة مؤقتاً... اضغط «استئناف» للمتابعة.');
        await new Promise((r) => setTimeout(r, 350));
      }
      if (stopRef.current) break;

      const batch = workingPlan[i];
      if (retryFailedOnly && batch.status !== 'failed') continue;

      workingPlan = workingPlan.map((b, idx) =>
        idx === i ? { ...b, status: 'running', errorMessage: undefined, errorCode: undefined } : b
      );
      setBatches(workingPlan);

      try {
        let batchBytes = 0;
        let resp;

        if (isDocxMode && docxFile) {
          setStatusMessage('جارٍ قراءة ملف Word (.docx) وإرساله لاستخراج النص المباشر...');
          const documentBase64 = await readFileAsRawBase64(docxFile);
          batchBytes = docxFile.size;
          setStatusMessage(
            `جارٍ إرسال مستند Word (${formatBytesCompact(batchBytes)}) إلى ${providerLabel} للتصنيف والاستخراج...`
          );
          resp = await submitHybridBatch({
            textbookId,
            chapterUnitId,
            fileHint,
            sourceFileName: docxFile.name,
            telegramUrl: telegramUrl.trim() || null,
            saveStatus,
            jobId: currentJobIdRef.current,
            documentBase64,
            documentMimeType: DOCX_MIME_TYPE,
          });
        } else if (opened) {
          setStatusMessage(
            `جارٍ استخراج النص من الصفحات [${batch.pages.join(', ')}] محلياً في المتصفح...`
          );
          const extractedTextPages: Array<{ pageNumber: number; text: string }> = [];
          let totalTextChars = 0;
          const { extractLocalPdfPageText } = await import('../../lib/browserPdfSlicer');
          for (const pNum of batch.pages) {
            const pageText = await extractLocalPdfPageText(opened.pdfDoc, pNum);
            const chars = countNonWhitespaceChars(pageText);
            if (chars > 0) {
              extractedTextPages.push({ pageNumber: pNum, text: pageText });
              totalTextChars += chars;
            }
          }

          if (totalTextChars >= MIN_MEANINGFUL_TEXT_CHARS) {
            batchBytes = extractedTextPages.reduce(
              (acc, p) => acc + new TextEncoder().encode(p.text).byteLength,
              0
            );
            setStatusMessage(
              `جارٍ إرسال نص الصفحات [${batch.pages.join(', ')}] (${formatBytesCompact(
                batchBytes
              )}) إلى ${providerLabel} للتصنيف والاستخراج...`
            );
            resp = await submitHybridBatch({
              textbookId,
              chapterUnitId,
              fileHint,
              sourceFileName: opened.fileName,
              telegramUrl: telegramUrl.trim() || null,
              saveStatus,
              jobId: currentJobIdRef.current,
              textPages: extractedTextPages,
            });
          } else if (canUseVisionFallback) {
            setStatusMessage(
              `الصفحات [${batch.pages.join(', ')}] مصوّرة؛ جارٍ تحويلها محلياً وإرسالها إلى Gemini...`
            );
            const slicedPages = [];
            const newThumbs: Record<number, string> = {};
            const { slicePdfPageToJpeg } = await import('../../lib/browserPdfSlicer');
            for (const pNum of batch.pages) {
              const sliced = await slicePdfPageToJpeg(opened.pdfDoc, pNum);
              slicedPages.push(sliced.payload);
              batchBytes += sliced.estimatedBytes;
              if (sliced.thumbnailDataUrl) newThumbs[pNum] = sliced.thumbnailDataUrl;
            }
            setPageThumbnails((prev) => ({ ...prev, ...newThumbs }));
            resp = await submitHybridBatch({
              textbookId,
              chapterUnitId,
              fileHint,
              sourceFileName: opened.fileName,
              telegramUrl: telegramUrl.trim() || null,
              saveStatus,
              jobId: currentJobIdRef.current,
              pages: slicedPages,
            });
          } else {
            throw new HybridApiError({
              status: 422,
              code: 'AI_PDF_SCANNED_NO_TEXT',
              message:
                'هذا ملف PDF مصوّر (صفحات بدون نص قابل للنسخ). يرجى رفع ملف PDF نصي أو ملف Word (.docx)، أو لصق النص مباشرة.',
              detail: 'PDF contains no extractable text layer and no vision model is configured.',
            });
          }
        } else {
          throw new Error('لم يتم اختيار ملف صالح للتحليل.');
        }

        currentJobIdRef.current = resp.jobId || currentJobIdRef.current;
        setSessionDetectedType(resp.detectedFileType);
        setSessionCounts((prev) => mergeCounts(prev, resp.counts));

        workingPlan = workingPlan.map((b, idx) =>
          idx === i
            ? {
                ...b,
                status: 'done',
                modelUsed: resp.modelUsed,
                detectedFileType: resp.detectedFileType,
                bytes: batchBytes,
              }
            : b
        );
        setBatches(workingPlan);
      } catch (err: any) {
        const isHybridErr = err instanceof HybridApiError;
        const diag: StructuredErrorState = {
          code: isHybridErr ? err.code : 'BATCH_ERROR',
          message: err?.message || 'فشل تحليل الدفعة.',
          detail: isHybridErr ? err.detail : undefined,
          attemptedModels: isHybridErr ? err.attemptedModels : undefined,
        };
        setLastError(diag);
        workingPlan = workingPlan.map((b, idx) =>
          idx === i
            ? {
                ...b,
                status: 'failed',
                errorMessage: diag.message,
                errorCode: diag.code,
                errorDetail: diag.detail,
                attemptedModels: diag.attemptedModels,
              }
            : b
        );
        setBatches(workingPlan);
      }
    }

    setIsRunning(false);
    setIsPaused(false);
    await loadUnits(textbookId);

    const doneCount = workingPlan.filter((b) => b.status === 'done').length;
    const failedCount = workingPlan.filter((b) => b.status === 'failed').length;
    if (!stopRef.current) {
      setStatusMessage(
        failedCount === 0
          ? `اكتملت جميع الدفعات (${doneCount}/${workingPlan.length}) بنجاح دون تخزين الملف الأصلي سحابياً.`
          : `انتهت الدفعات: ${doneCount} ناجحة، ${failedCount} فاشلة. يمكنك إعادة محاولة الفاشلة.`
      );
      if (doneCount > 0) {
        showToast('success', `تم تحليل وحفظ ${doneCount} دفعة بنجاح. يمكنك الانتقال للمراجعة.`);
      }
    }
  };

  const handleStartIngestion = () => {
    const plan = buildBatchPlan(pageStart, pageEnd, batchSize);
    if (plan.length === 0) {
      showToast('error', 'تأكد من صحة نطاق الصفحات.');
      return;
    }
    executeBatchList(plan, false);
  };

  const handleRetryFailed = () => {
    executeBatchList(batches, true);
  };

  const handleReanalyzeSinglePage = async (pageNum: number) => {
    const opened = openedPdfRef.current;
    if (!opened) {
      showToast('error', 'افتح نفس ملف PDF في تبويب «الرفع والتحليل» لإعادة تحليل الصفحة.');
      return;
    }
    setReanalyzingPage(pageNum);
    try {
      const { extractLocalPdfPageText, slicePdfPageToJpeg } = await import('../../lib/browserPdfSlicer');
      const pageText = await extractLocalPdfPageText(opened.pdfDoc, pageNum);
      if (countNonWhitespaceChars(pageText) >= MIN_MEANINGFUL_TEXT_CHARS) {
        await submitHybridBatch({
          textbookId,
          chapterUnitId,
          fileHint,
          sourceFileName: opened.fileName,
          telegramUrl: telegramUrl.trim() || null,
          saveStatus: 'draft',
          replaceExistingForPages: true,
          textPages: [{ pageNumber: pageNum, text: pageText }],
        });
      } else if (health?.provider === 'gemini') {
        const sliced = await slicePdfPageToJpeg(opened.pdfDoc, pageNum);
        if (sliced.thumbnailDataUrl) {
          setPageThumbnails((prev) => ({ ...prev, [pageNum]: sliced.thumbnailDataUrl }));
        }
        await submitHybridBatch({
          textbookId,
          chapterUnitId,
          fileHint,
          sourceFileName: opened.fileName,
          telegramUrl: telegramUrl.trim() || null,
          saveStatus: 'draft',
          replaceExistingForPages: true,
          pages: [sliced.payload],
        });
      } else {
        throw new HybridApiError({
          status: 422,
          code: 'AI_PDF_SCANNED_NO_TEXT',
          message:
            'هذه الصفحة مصوّرة (بدون نص قابل للنسخ). يرجى رفع ملف PDF نصي أو ملف Word (.docx)، أو لصق النص مباشرة.',
        });
      }
      showToast('success', `تمت إعادة تحليل الصفحة ${pageNum} واستبدال المسودات السابقة.`);
      await loadReview(chapterUnitId, textbookId);
    } catch (err: any) {
      showToast('error', err?.message || `تعذر إعادة تحليل الصفحة ${pageNum}.`);
    } finally {
      setReanalyzingPage(null);
    }
  };

  const progressPct = useMemo(() => {
    if (batches.length === 0) return 0;
    const finished = batches.filter((b) => b.status === 'done' || b.status === 'failed').length;
    return Math.round((finished / batches.length) * 100);
  }, [batches]);

  const failedBatchesCount = useMemo(
    () => batches.filter((b) => b.status === 'failed').length,
    [batches]
  );

  // Filtered review lists
  const filteredReview = useMemo(() => {
    if (!reviewData) return { chunks: [], exercises: [], flashcards: [] };
    const statusOk = (s: string) => reviewStatusFilter === 'all' || s === reviewStatusFilter;
    const lessonOk = (uId?: string | null) =>
      reviewLessonFilter === 'all' || uId === reviewLessonFilter;

    const chunks = reviewData.chunks.filter((c) => {
      if (!statusOk(c.status) || !lessonOk(c.unit_id)) return false;
      const isMistake = c.metadata?.kind === 'common_mistake';
      if (reviewCategoryFilter === 'all') return true;
      if (reviewCategoryFilter === 'chunks') return !isMistake;
      if (reviewCategoryFilter === 'mistakes') return isMistake;
      return false;
    });

    const exercises = reviewData.exercises.filter((e) => {
      if (!statusOk(e.status) || !lessonOk(e.unit_id)) return false;
      if (reviewCategoryFilter === 'all') return true;
      if (reviewCategoryFilter === 'explanation') return e.track === 'explanation';
      if (reviewCategoryFilter === 'homework') return e.track === 'homework';
      if (reviewCategoryFilter === 'exam') return e.track === 'exam';
      if (reviewCategoryFilter === 'ministerial') return e.is_ministerial;
      return false;
    });

    const flashcards = reviewData.flashcards.filter((f) => {
      if (!statusOk(f.status) || !lessonOk(f.unit_id)) return false;
      return reviewCategoryFilter === 'all' || reviewCategoryFilter === 'flashcards';
    });

    return { chunks, exercises, flashcards };
  }, [reviewData, reviewStatusFilter, reviewCategoryFilter, reviewLessonFilter]);

  const openEditExercise = (ex: QuizletExerciseItem) => {
    setEditingKind('exercise');
    setEditingId(ex.id);
    setEditDraft({
      title: ex.title || '',
      statement: ex.statement,
      unit_id: ex.unit_id,
      track: ex.track,
      difficulty: ex.difficulty,
      origin: ex.origin,
      status: ex.status,
      source_label: ex.source_label || '',
      solutionId: ex.solution?.id || null,
      method_title: ex.solution?.method_title || 'الحل النموذجي',
      final_answer: ex.solution?.final_answer || '',
      common_mistake: ex.solution?.common_mistake || '',
      stepsJson: JSON.stringify(ex.solution?.steps || [], null, 2),
    });
  };

  const openEditChunk = (ch: HybridReviewResponse['chunks'][number]) => {
    setEditingKind('chunk');
    setEditingId(ch.id);
    setEditDraft({
      title: ch.title || '',
      content_markdown: ch.content_markdown,
      block_type: ch.block_type,
      unit_id: ch.unit_id || '',
      status: ch.status,
    });
  };

  const openEditFlashcard = (fc: HybridReviewResponse['flashcards'][number]) => {
    setEditingKind('flashcard');
    setEditingId(fc.id);
    setEditDraft({
      front_prompt: fc.front_prompt,
      back_content: fc.back_content,
      back_latex: fc.back_latex || '',
      example: fc.example || '',
      unit_id: fc.unit_id || '',
      status: fc.status,
    });
  };

  const handleSaveEdit = async (overrideStatus?: SmartSaveStatus) => {
    if (!editingKind || !editingId) return;
    setSavingEdit(true);
    try {
      if (editingKind === 'exercise') {
        let parsedSteps = [];
        try {
          parsedSteps = JSON.parse(editDraft.stepsJson || '[]');
        } catch {
          showToast('error', 'صيغة JSON لخطوات الحل غير صالحة.');
          setSavingEdit(false);
          return;
        }
        await updateHybridItem('exercise', editingId, {
          title: editDraft.title,
          statement: editDraft.statement,
          unit_id: editDraft.unit_id,
          track: editDraft.track as SmartPurposeTrack,
          difficulty: editDraft.difficulty as SmartDifficulty,
          origin: editDraft.origin,
          source_label: editDraft.source_label,
          status: overrideStatus || editDraft.status,
          solution: {
            id: editDraft.solutionId,
            method_title: editDraft.method_title,
            final_answer: editDraft.final_answer,
            common_mistake: editDraft.common_mistake,
            steps: parsedSteps,
          },
        });
      } else if (editingKind === 'chunk') {
        await updateHybridItem('chunk', editingId, {
          title: editDraft.title,
          content_markdown: editDraft.content_markdown,
          block_type: editDraft.block_type,
          unit_id: editDraft.unit_id,
          status: overrideStatus || editDraft.status,
        });
      } else if (editingKind === 'flashcard') {
        await updateHybridItem('flashcard', editingId, {
          front_prompt: editDraft.front_prompt,
          back_content: editDraft.back_content,
          back_latex: editDraft.back_latex,
          example: editDraft.example,
          unit_id: editDraft.unit_id,
          status: overrideStatus || editDraft.status,
        });
      }
      setEditingKind(null);
      setEditingId(null);
      showToast('success', overrideStatus === 'published' ? 'تم الحفظ والنشر.' : 'تم حفظ التعديل.');
      await loadReview(chapterUnitId, textbookId);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر حفظ التعديلات.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickPublishItem = async (
    kind: 'chunk' | 'exercise' | 'flashcard',
    id: string
  ) => {
    try {
      await updateHybridItem(kind, id, { status: 'published' });
      showToast('success', 'تم اعتماد العنصر ونشره.');
      await loadReview(chapterUnitId, textbookId);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر نشر العنصر.');
    }
  };

  const handleDeleteItem = async (kind: 'chunk' | 'exercise' | 'flashcard', id: string) => {
    try {
      await deleteHybridItem(kind, id);
      showToast('success', 'تم حذف العنصر بنجاح.');
      await loadReview(chapterUnitId, textbookId);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر حذف العنصر.');
    }
  };

  const handleGenerateChapterSummary = async () => {
    if (!chapterUnitId || chapterUnitId === 'auto') {
      showToast('error', 'اختر فصلاً محدداً من القائمة العلوية لتوليد ملخصه.');
      return;
    }
    setGeneratingSummary(true);
    try {
      const res = await generateHybridChapterSummary(chapterUnitId);
      setSummaryMarkdown(res.summary);
      setSummaryModelUsed(res.modelUsed);
      showToast('success', `تم توليد ملخص الفصل عبر ${res.modelUsed}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر توليد ملخص الفصل.');
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handlePublishChapter = async () => {
    if (!textbookId) return;
    setPublishingChapter(true);
    try {
      const res = await publishHybridChapter({
        chapterUnitId: chapterUnitId !== 'auto' ? chapterUnitId : undefined,
        textbookId,
      });
      showToast(
        'success',
        `تم نشر ${res.publishedUnits} وحدة و${res.publishedExercises || 0} سؤالاً للطلاب.`
      );
      await loadReview(chapterUnitId, textbookId);
      await loadUnits(textbookId);
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر نشر الفصل.');
    } finally {
      setPublishingChapter(false);
    }
  };

  const studySuitePreviewUrl =
    textbookId && chapterUnitId && chapterUnitId !== 'auto'
      ? `/curriculum/textbooks/${textbookId}?chapter=${encodeURIComponent(chapterUnitId)}`
      : textbookId
      ? `/curriculum/textbooks/${textbookId}`
      : '/curriculum';

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7FC] text-[#1E1A2E] pb-16">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 left-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header & Smart Context Bar */}
      <div className="bg-white border-b border-[#E7E3F3] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#4D3C82] text-white flex items-center justify-center shadow-sm">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-[#2D2352]">
                  استوديو المناهج الذكي — مِعيار
                </h1>
                <p className="text-xs text-[#6B628A]">
                  تقطيع محلي بالمتصفح (صفر تخزين PDF سحابي) • تصنيف تلقائي بالذكاء الاصطناعي • نشر فوري لوضع Quizlet
                </p>
              </div>
            </div>

            {/* Gemini Health Probe Badge */}
            <div className="flex items-center gap-2 flex-wrap">
              {health ? (
                <div
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
                    health.ok
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                  title={health.detail || ''}
                >
                  {health.ok ? (
                    <>
                      <Wifi className="w-3.5 h-3.5" />
                      <span>
                        متصل ({health.provider === 'groq' ? 'Groq' : health.provider === 'gemini' ? 'Gemini' : 'AI'}): {health.model || health.activeModel}
                        {typeof health.latencyMs === 'number' ? ` · ${health.latencyMs}ms` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3.5 h-3.5" />
                      <span>
                        {health.provider === 'groq' ? 'Groq: ' : health.provider === 'gemini' ? 'Gemini: ' : ''}
                        {health.code || health.errorCode || 'غير متصل'}
                      </span>
                    </>
                  )}
                </div>
              ) : null}
              <button
                type="button"
                onClick={runHealthProbe}
                disabled={checkingHealth}
                className="px-3 py-1.5 rounded-lg border border-[#D8D2EB] bg-[#F8F7FC] hover:bg-[#EFEBF9] text-xs font-semibold text-[#4D3C82] flex items-center gap-1.5 transition"
              >
                {checkingHealth ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                فحص اتصال {health?.provider === 'groq' ? 'Groq' : health?.provider === 'gemini' ? 'Gemini' : 'الذكاء الاصطناعي'}
              </button>
              <Link
                to={studySuitePreviewUrl}
                className="px-3 py-1.5 rounded-lg bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                معاينة الطالب
              </Link>
            </div>
          </div>

          {/* Transparent Gemini Health Diagnostic Strip */}
          {health && !health.ok && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold">
                      <span dir="ltr" className="font-mono bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded text-[11px] ml-1.5">
                        {health.code || health.errorCode || 'AI_ERROR'}
                      </span>
                      <span>
                        {health.error ||
                          `تعذر التحقق من اتصال ${health.provider === 'groq' ? 'Groq' : health.provider === 'gemini' ? 'Gemini' : 'مزوّد الذكاء الاصطناعي'}.`}
                      </span>
                    </div>
                    <div className="text-[11px] text-rose-700 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      {typeof health.keyConfigured === 'boolean' && (
                        <span>
                          المفتاح: {health.keyConfigured ? `مهيأ (${health.keySource || 'env'})` : 'غير مضبوط'}
                        </span>
                      )}
                      {health.checkedAt && (
                        <span dir="ltr">
                          {new Date(health.checkedAt).toLocaleTimeString('en-GB', { hour12: false })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {(health.detail || (health.attemptedModels && health.attemptedModels.length > 0)) && (
                  <button
                    type="button"
                    onClick={() => setShowHealthDetails((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-100 text-[11px] font-bold text-rose-800 flex items-center gap-1 shrink-0 transition"
                  >
                    {showHealthDetails ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        إخفاء التفاصيل
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        التفاصيل التقنية
                      </>
                    )}
                  </button>
                )}
              </div>
              {showHealthDetails && (
                <div className="space-y-1.5 pt-1 border-t border-rose-200/70">
                  {health.detail && (
                    <p dir="ltr" className="text-[11px] bg-white/80 rounded-lg p-2 font-mono break-all text-left text-rose-950">
                      {health.detail}
                    </p>
                  )}
                  {health.attemptedModels && health.attemptedModels.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold">النماذج التي تمت تجربتها:</div>
                      {health.attemptedModels.map((am, idx) => (
                        <div
                          key={`${am.model}-${idx}`}
                          dir="ltr"
                          className="text-[10px] font-mono bg-white/80 px-2 py-1 rounded text-left break-all"
                        >
                          {am.model} → {am.status ?? am.code ?? 'ERR'}: {am.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Selectors row */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                الكتاب الدراسي
              </label>
              {loadingCatalog ? (
                <div className="h-10 rounded-xl bg-[#F3F0FA] animate-pulse" />
              ) : allTextbooks.length === 0 ? (
                <button
                  type="button"
                  onClick={handleSeedDefault}
                  disabled={seedingDefault}
                  className="w-full h-10 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#2D2352] font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  {seedingDefault ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <BookOpen className="w-4 h-4" />
                  )}
                  تهيئة المنهج العراقي الافتراضي (رياضيات السادس العلمي)
                </button>
              ) : (
                <select
                  value={textbookId}
                  onChange={(e) => setTextbookId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#D8D2EB] bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                >
                  {allTextbooks.map((tb) => (
                    <option key={tb.id} value={tb.id}>
                      {tb.title} — ({tb.subtitle})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                الفصل المستهدف
              </label>
              <select
                value={chapterUnitId}
                onChange={(e) => setChapterUnitId(e.target.value)}
                disabled={!textbookId}
                className="w-full h-10 rounded-xl border border-[#D8D2EB] bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
              >
                <option value="auto">✨ توزيع تلقائي على الفصول والمواضيع (AI)</option>
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.unit_code ? `[${ch.unit_code}] ` : ''}
                    {ch.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={() => setShowAddChapter(true)}
                disabled={!textbookId}
                className="w-full h-10 rounded-xl border border-[#4D3C82] text-[#4D3C82] hover:bg-[#F3F0FA] font-semibold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                فصل جديد
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-4 flex gap-2 border-t border-[#F0ECF8] pt-3 overflow-x-auto">
            {[
              { id: 'ingest' as StudioTab, label: '1. الرفع والتحليل التلقائي', icon: FileUp },
              {
                id: 'review' as StudioTab,
                label: '2. المراجعة والتعديل جنباً إلى جنب',
                icon: Edit3,
              },
              {
                id: 'publish' as StudioTab,
                label: '3. ملخص الفصل والنشر للطلاب',
                icon: ShieldCheck,
              },
              ...(isAdmin
                ? [
                    {
                      id: 'evolution' as StudioTab,
                      label: '4. مركز التطوير والتعلّم الذاتي (AI)',
                      icon: Brain,
                    },
                  ]
                : []),
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap transition ${
                    active
                      ? 'bg-[#4D3C82] text-white shadow-sm'
                      : 'bg-[#F3F0FA] text-[#4D3C82] hover:bg-[#E7E1F6]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6">
        {/* ==================== TAB 1: INGEST ==================== */}
        {activeTab === 'ingest' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Upload Config Card */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#2D2352]">
                      محرك التحليل والتصنيف التلقائي (استخراج نصي مباشر — صفر تخزين)
                    </h2>
                    <p className="text-xs text-[#6B628A] mt-0.5">
                      يُستخرج النص من ملفات PDF وWord (.docx) مباشرةً ويُرسل إلى الذكاء الاصطناعي (Groq / Gemini) للتصنيف والتوزيع في Supabase دون تخزين الملف الأصلي سحابياً.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FEF5E8] border border-[#F0B775] text-[#945B1A] text-[11px] font-bold shrink-0">
                    لا يُرفع الملف سحابياً
                  </span>
                </div>

                {/* File dropzone */}
                <label className="block border-2 border-dashed border-[#C7BFE3] hover:border-[#4D3C82] bg-[#FAF9FE] rounded-2xl p-6 text-center cursor-pointer transition">
                  <input
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    disabled={isRunning}
                    onChange={(e) => handleSelectLocalPdf(e.target.files?.[0] || null)}
                  />
                  <FileUp className="w-8 h-8 text-[#4D3C82] mx-auto mb-2" />
                  {localFileName ? (
                    <div>
                      <p className="text-sm font-bold text-[#2D2352]">{localFileName}</p>
                      <p className="text-xs text-[#6B628A] mt-1">
                        {localFileKind === 'docx'
                          ? `مستند Word (.docx) • ${formatBytesCompact(localFileSize)} • جاهز لاستخراج النص المباشر`
                          : `${pdfPageCount} صفحة • ${formatBytesCompact(localFileSize)} • جاهز لاستخراج النص المحلي`}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-bold text-[#2D2352]">
                        اضغط لاختيار ملف PDF نصي أو Word (.docx) من جهازك
                      </p>
                      <p className="text-xs text-[#6B628A] mt-1">
                        يدعم الكتب المنهجية، الملازم الوزارية، ومستندات Word الحديثة (.docx)
                      </p>
                    </div>
                  )}
                </label>

                {/* Options grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                      نوع الملف
                    </label>
                    <select
                      value={fileHint}
                      onChange={(e) => setFileHint(e.target.value as any)}
                      disabled={isRunning}
                      className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm bg-white"
                    >
                      <option value="auto">✨ اكتشاف تلقائي (منهجي / وزاري / مختلط)</option>
                      <option value="textbook">📘 كتاب منهجي / شرح</option>
                      <option value="ministerial">🏆 أسئلة وحلول وزارية</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                      حالة الحفظ
                    </label>
                    <select
                      value={saveStatus}
                      onChange={(e) => setSaveStatus(e.target.value as SmartSaveStatus)}
                      disabled={isRunning}
                      className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm bg-white"
                    >
                      <option value="draft">📝 مسودة للمراجعة قبل النشر (موصى به)</option>
                      <option value="published">✅ نشر مباشر للطلاب</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                        من صفحة
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, pdfPageCount)}
                        value={pageStart}
                        disabled={isRunning || !pdfPageCount}
                        onChange={(e) => setPageStart(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                        إلى صفحة
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, pdfPageCount)}
                        value={pageEnd}
                        disabled={isRunning || !pdfPageCount}
                        onChange={(e) => setPageEnd(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                      عدد الصفحات في الدفعة الواحدة
                    </label>
                    <select
                      value={batchSize}
                      onChange={(e) => setBatchSize(Number(e.target.value) === 1 ? 1 : 2)}
                      disabled={isRunning}
                      className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm bg-white"
                    >
                      <option value={2}>صفحتان في الدفعة (متوازن وسريع)</option>
                      <option value={1}>صفحة واحدة في الدفعة (الأكثر أماناً للدقة القصوى)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                    رابط تحميل الملف الأصلي من Telegram (اختياري)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    placeholder="https://t.me/your_channel/123"
                    value={telegramUrl}
                    onChange={(e) => setTelegramUrl(e.target.value)}
                    disabled={isRunning}
                    className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm text-left"
                  />
                </div>

                {/* Inline Health Warning Banner Above Start Button */}
                {health && !health.ok && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">
                          فحص اتصال {health.provider === 'groq' ? 'Groq' : health.provider === 'gemini' ? 'Gemini' : 'الذكاء الاصطناعي'} غير ناجح ({health.code || health.errorCode || 'ERROR'})
                        </div>
                        <p className="text-[11px] text-amber-800 mt-0.5">
                          {health.error || health.detail || 'قد تفشل الدفعات حتى يتم تصحيح إعدادات الاتصال.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={runHealthProbe}
                      disabled={checkingHealth}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 transition"
                    >
                      {checkingHealth ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      إعادة فحص الاتصال
                    </button>
                  </div>
                )}

                {/* Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {!isRunning ? (
                    <button
                      type="button"
                      onClick={handleStartIngestion}
                      disabled={!pdfPageCount || !textbookId}
                      className="px-5 py-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-bold text-sm flex items-center gap-2 shadow-sm transition disabled:opacity-50"
                    >
                      <Sparkles className="w-4 h-4" />
                      بدء التحليل والتصنيف التلقائي
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !pauseRef.current;
                          pauseRef.current = next;
                          setIsPaused(next);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-[#F0B775] text-[#2D2352] font-bold text-sm flex items-center gap-2"
                      >
                        {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                        {isPaused ? 'استئناف' : 'إيقاف مؤقت'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopRef.current = true;
                        }}
                        className="px-4 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-sm flex items-center gap-2"
                      >
                        <Square className="w-4 h-4" />
                        إيقاف نهائي
                      </button>
                    </>
                  )}
                  {failedBatchesCount > 0 && !isRunning && (
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      className="px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 font-bold text-sm flex items-center gap-2"
                    >
                      <RotateCcw className="w-4 h-4" />
                      إعادة محاولة الفاشلة ({failedBatchesCount})
                    </button>
                  )}
                </div>
              </div>

              {/* Live 6-category Counters & Progress */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-[#2D2352]">إحصائيات الاستخراج المباشرة</h3>
                    {sessionDetectedType && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82] text-[11px] font-bold">
                        {sessionDetectedType === 'ministerial'
                          ? 'ملف وزاري'
                          : sessionDetectedType === 'textbook'
                          ? 'كتاب منهجي'
                          : 'ملف مختلط'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'كتل الشرح والمفاهيم', value: sessionCounts.explanationBlocks, tone: 'bg-[#F3F0FA] text-[#4D3C82]' },
                      { label: 'أمثلة الشرح المتدرّج', value: sessionCounts.explanationQuestions, tone: 'bg-indigo-50 text-indigo-700' },
                      { label: 'أسئلة الواجبات', value: sessionCounts.homeworkQuestions, tone: 'bg-sky-50 text-sky-700' },
                      { label: 'اختبارات ووزاريات', value: sessionCounts.examQuestions + sessionCounts.ministerialQuestions, tone: 'bg-amber-50 text-amber-800' },
                      { label: 'أخطاء شائعة', value: sessionCounts.commonMistakesExtracted, tone: 'bg-orange-50 text-orange-700' },
                      { label: 'بطاقات Quizlet', value: sessionCounts.flashcardsCreated, tone: 'bg-emerald-50 text-emerald-700' },
                    ].map((stat) => (
                      <div key={stat.label} className={`rounded-xl p-3 ${stat.tone}`}>
                        <div className="text-2xl font-extrabold">{stat.value}</div>
                        <div className="text-[11px] font-semibold opacity-85 mt-0.5">{stat.label}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 text-xs text-[#6B628A] flex items-center justify-between">
                    <span>فصول جديدة: {sessionCounts.chaptersCreated}</span>
                    <span>دروس جديدة: {sessionCounts.lessonsCreated}</span>
                    <span>حلول موثّقة: {sessionCounts.solutionsCreated}</span>
                  </div>
                </div>

                {/* Progress Bar */}
                {(batches.length > 0 || statusMessage) && (
                  <div className="bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold text-[#2D2352]">
                      <span>تقدّم الدفعات</span>
                      <span>{progressPct}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-[#EFEBF9] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#4D3C82] transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    {statusMessage && (
                      <p className="text-xs text-[#59507A] flex items-center gap-1.5">
                        {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                        <span>{statusMessage}</span>
                      </p>
                    )}

                    {/* Per-batch status pills */}
                    {batches.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                          {batches.map((b) => {
                            const isFailed = b.status === 'failed';
                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => {
                                  if (isFailed) {
                                    setExpandedBatchId((prev) => (prev === b.id ? null : b.id));
                                  }
                                }}
                                title={b.errorCode ? `[${b.errorCode}] ${b.errorMessage || ''}` : b.errorMessage || b.modelUsed || ''}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 ${
                                  b.status === 'done'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default'
                                    : b.status === 'running'
                                    ? 'bg-[#EFEBF9] border-[#8B85C9] text-[#4D3C82] cursor-default'
                                    : isFailed
                                    ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100 cursor-pointer'
                                    : 'bg-gray-50 border-gray-200 text-gray-500 cursor-default'
                                }`}
                              >
                                {b.status === 'running' && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>ص {b.pages.join('-')}</span>
                                {isFailed && b.errorCode && (
                                  <span dir="ltr" className="font-mono text-[9px] opacity-80">
                                    ({b.errorCode})
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Expandable per-batch failure cards */}
                        {batches
                          .filter((b) => b.status === 'failed')
                          .map((b) => {
                            const isExpanded = expandedBatchId === b.id;
                            return (
                              <div
                                key={`err-${b.id}`}
                                className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-[11px] text-rose-900 space-y-1.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => setExpandedBatchId(isExpanded ? null : b.id)}
                                  className="w-full flex items-center justify-between gap-2 text-right font-bold"
                                >
                                  <span className="flex items-center gap-1.5 flex-wrap">
                                    <span>دفعة ص {b.pages.join('-')}</span>
                                    {b.errorCode && (
                                      <span dir="ltr" className="font-mono text-[10px] bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded">
                                        {b.errorCode}
                                      </span>
                                    )}
                                  </span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </button>
                                <p className="text-rose-800 leading-snug">{b.errorMessage}</p>
                                {isExpanded && (
                                  <div className="space-y-1 pt-1 border-t border-rose-200/70">
                                    {b.errorDetail && (
                                      <p dir="ltr" className="text-[10px] font-mono bg-white/80 rounded p-1.5 break-all text-left">
                                        {b.errorDetail}
                                      </p>
                                    )}
                                    {b.attemptedModels && b.attemptedModels.length > 0 && (
                                      <div className="space-y-0.5">
                                        {b.attemptedModels.map((am, idx) => (
                                          <div
                                            key={`${am.model}-${idx}`}
                                            dir="ltr"
                                            className="text-[10px] font-mono bg-white/70 px-1.5 py-0.5 rounded text-left break-all"
                                          >
                                            {am.model} → {am.status ?? am.code ?? 'ERR'}: {am.message}
                                          </div>
                                        ))}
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

                {/* Structured Error Diagnostic Banner (Never Swallowed) */}
                {lastError && (
                  <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-900 space-y-2">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {lastError.code ? `[${lastError.code}] ` : ''}
                        {lastError.message}
                      </span>
                    </div>
                    {lastError.detail && (
                      <p dir="ltr" className="text-[11px] bg-white/70 rounded-lg p-2 font-mono break-all text-left">
                        {lastError.detail}
                      </p>
                    )}
                    {lastError.attemptedModels && lastError.attemptedModels.length > 0 && (
                      <div className="space-y-1">
                        <div className="font-semibold text-[11px]">النماذج التي تمت تجربتها:</div>
                        {lastError.attemptedModels.map((am, idx) => (
                          <div
                            key={`${am.model}-${idx}`}
                            dir="ltr"
                            className="text-[10px] font-mono bg-white/60 px-2 py-1 rounded text-left"
                          >
                            {am.model} → {am.status ?? am.code ?? 'ERR'}: {am.message}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: REVIEW SIDE-BY-SIDE ==================== */}
        {activeTab === 'review' && (
          <div className="space-y-5">
            {/* Filters */}
            <div className="bg-white rounded-2xl border border-[#E7E3F3] p-4 shadow-sm flex flex-wrap items-center gap-3 justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={reviewStatusFilter}
                  onChange={(e) => setReviewStatusFilter(e.target.value as any)}
                  className="h-9 rounded-lg border border-[#D8D2EB] px-3 text-xs font-semibold"
                >
                  <option value="all">كل الحالات</option>
                  <option value="draft">مسودة فقط</option>
                  <option value="published">منشور فقط</option>
                </select>
                <select
                  value={reviewCategoryFilter}
                  onChange={(e) => setReviewCategoryFilter(e.target.value as ReviewCategoryFilter)}
                  className="h-9 rounded-lg border border-[#D8D2EB] px-3 text-xs font-semibold"
                >
                  <option value="all">كل الفئات</option>
                  <option value="chunks">كتل الشرح والمفاهيم</option>
                  <option value="explanation">أسئلة الشرح المتدرّج</option>
                  <option value="homework">واجبات وتدريبات</option>
                  <option value="exam">بنك الاختبارات</option>
                  <option value="ministerial">وزاريات فقط</option>
                  <option value="mistakes">أخطاء شائعة</option>
                  <option value="flashcards">بطاقات Quizlet</option>
                </select>
                <select
                  value={reviewLessonFilter}
                  onChange={(e) => setReviewLessonFilter(e.target.value)}
                  className="h-9 rounded-lg border border-[#D8D2EB] px-3 text-xs font-semibold"
                >
                  <option value="all">كل الدروس</option>
                  {(reviewData?.units || [])
                    .filter((u) => u.unit_type !== 'chapter')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => loadReview(chapterUnitId, textbookId)}
                disabled={loadingReview}
                className="h-9 px-3 rounded-lg bg-[#F3F0FA] text-[#4D3C82] text-xs font-bold flex items-center gap-1.5"
              >
                {loadingReview ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                تحديث
              </button>
            </div>

            {loadingReview && !reviewData ? (
              <div className="bg-white rounded-2xl p-12 text-center text-[#6B628A]">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                جارٍ تحميل العناصر المستخرجة...
              </div>
            ) : !reviewData ||
              (filteredReview.chunks.length === 0 &&
                filteredReview.exercises.length === 0 &&
                filteredReview.flashcards.length === 0) ? (
              <div className="bg-white rounded-2xl border border-[#E7E3F3] p-12 text-center text-[#6B628A]">
                لا توجد عناصر مطابقة للفلتر الحالي في هذا الفصل.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Exercises */}
                {filteredReview.exercises.map((ex) => {
                  const thumb = ex.source_page_number
                    ? pageThumbnails[ex.source_page_number]
                    : undefined;
                  return (
                    <div
                      key={ex.id}
                      className="bg-white rounded-2xl border border-[#E7E3F3] p-4 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-4"
                    >
                      <div className={thumb ? 'lg:col-span-8 space-y-3' : 'lg:col-span-12 space-y-3'}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                ex.status === 'published'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {ex.status === 'published' ? 'منشور' : 'مسودة'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82]">
                              {ex.track === 'explanation'
                                ? 'شرح متدرّج'
                                : ex.track === 'exam'
                                ? 'اختبار'
                                : 'واجب'}
                            </span>
                            {ex.is_ministerial && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FEF5E8] text-[#945B1A] border border-[#F0B775]">
                                وزاري {ex.source_year || ''}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                              {ex.lesson_title} • ص {ex.source_page_number || '-'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditExercise(ex)}
                              className="px-2.5 py-1 rounded-lg bg-[#F3F0FA] hover:bg-[#E7E1F6] text-[#4D3C82] text-xs font-bold flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              تعديل
                            </button>
                            {ex.status !== 'published' && (
                              <button
                                type="button"
                                onClick={() => handleQuickPublishItem('exercise', ex.id)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                              >
                                نشر
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteItem('exercise', ex.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="text-sm text-[#1E1A2E] leading-relaxed">
                          <MathMarkdown content={ex.statement} />
                        </div>
                        {ex.solution && (
                          <div className="bg-[#FAF9FE] border border-[#E7E3F3] rounded-xl p-3 space-y-2">
                            <div className="text-xs font-bold text-[#4D3C82]">
                              {ex.solution.method_title}
                              {ex.solution.final_answer ? ` — الجواب: ` : ''}
                            </div>
                            {ex.solution.final_answer && (
                              <div className="text-sm font-semibold text-emerald-800">
                                <MathMarkdown content={ex.solution.final_answer} />
                              </div>
                            )}
                            {ex.solution.common_mistake && (
                              <div className="text-xs bg-orange-50 border border-orange-200 text-orange-800 rounded-lg p-2">
                                <strong>خطأ شائع: </strong>
                                <MathMarkdown content={ex.solution.common_mistake} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {thumb && (
                        <div className="lg:col-span-4 border-r border-[#F0ECF8] pr-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-[#6B628A]">
                              الصورة الأصلية — ص {ex.source_page_number}
                            </span>
                            {ex.source_page_number && (
                              <button
                                type="button"
                                onClick={() => handleReanalyzeSinglePage(ex.source_page_number!)}
                                disabled={reanalyzingPage === ex.source_page_number}
                                className="text-[11px] font-bold text-[#4D3C82] hover:underline flex items-center gap-1"
                              >
                                {reanalyzingPage === ex.source_page_number ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3 h-3" />
                                )}
                                إعادة تحليل الصفحة
                              </button>
                            )}
                          </div>
                          <img
                            src={thumb}
                            alt={`صفحة ${ex.source_page_number}`}
                            className="w-full rounded-xl border border-[#E7E3F3] object-contain max-h-72 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Source Chunks & Common Mistakes */}
                {filteredReview.chunks.map((ch) => {
                  const thumb = ch.page_number ? pageThumbnails[ch.page_number] : undefined;
                  const isMistake = ch.metadata?.kind === 'common_mistake';
                  return (
                    <div
                      key={ch.id}
                      className={`rounded-2xl border p-4 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-4 ${
                        isMistake ? 'bg-orange-50/50 border-orange-200' : 'bg-white border-[#E7E3F3]'
                      }`}
                    >
                      <div className={thumb ? 'lg:col-span-8 space-y-2' : 'lg:col-span-12 space-y-2'}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 text-[11px] font-bold">
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                ch.status === 'published'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {ch.status === 'published' ? 'منشور' : 'مسودة'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#EFEBF9] text-[#4D3C82]">
                              {isMistake ? 'خطأ شائع' : ch.block_type}
                            </span>
                            <span className="text-[#6B628A]">ص {ch.page_number || '-'}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditChunk(ch)}
                              className="px-2.5 py-1 rounded-lg bg-[#F3F0FA] text-[#4D3C82] text-xs font-bold"
                            >
                              تعديل
                            </button>
                            {ch.status !== 'published' && (
                              <button
                                type="button"
                                onClick={() => handleQuickPublishItem('chunk', ch.id)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                              >
                                نشر
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteItem('chunk', ch.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {ch.title && <h4 className="text-sm font-bold text-[#2D2352]">{ch.title}</h4>}
                        <div className="text-sm">
                          <MathMarkdown content={ch.content_markdown} />
                        </div>
                      </div>
                      {thumb && (
                        <div className="lg:col-span-4 border-r border-[#F0ECF8] pr-3 space-y-2">
                          <img
                            src={thumb}
                            alt={`صفحة ${ch.page_number}`}
                            className="w-full rounded-xl border border-[#E7E3F3] max-h-60 object-contain bg-white"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Flashcards */}
                {filteredReview.flashcards.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredReview.flashcards.map((fc) => (
                      <div
                        key={fc.id}
                        className="bg-white rounded-2xl border border-[#E7E3F3] p-4 shadow-sm space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                            بطاقة Quizlet • {fc.status === 'published' ? 'منشورة' : 'مسودة'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditFlashcard(fc)}
                              className="px-2 py-0.5 rounded bg-[#F3F0FA] text-[#4D3C82]"
                            >
                              تعديل
                            </button>
                            {fc.status !== 'published' && (
                              <button
                                type="button"
                                onClick={() => handleQuickPublishItem('flashcard', fc.id)}
                                className="px-2 py-0.5 rounded bg-emerald-600 text-white"
                              >
                                نشر
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteItem('flashcard', fc.id)}
                              className="p-1 text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="text-sm font-bold text-[#2D2352]">
                          <MathMarkdown content={fc.front_prompt} />
                        </div>
                        <div className="text-xs text-[#59507A] border-t border-[#F0ECF8] pt-2">
                          <MathMarkdown content={fc.back_content} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: SUMMARY & PUBLISH ==================== */}
        {activeTab === 'publish' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-4">
                <h2 className="text-base font-bold text-[#2D2352]">جاهزية الفصل للنشر للطلاب</h2>
                {reviewData ? (
                  <div className="space-y-2 text-xs">
                    {[
                      { label: 'الدروس والمواضيع', count: reviewData.counts.lessons },
                      { label: 'كتل الشرح والمفاهيم', count: reviewData.counts.chunks },
                      { label: 'الشرح المتدرّج والأمثلة', count: reviewData.counts.explanationQuestions },
                      { label: 'واجبات وتدريبات الطالب', count: reviewData.counts.homeworkQuestions },
                      { label: 'بنك الاختبارات والوزاريات', count: reviewData.counts.examQuestions + reviewData.counts.ministerialQuestions },
                      { label: 'الأخطاء الشائعة (الرادار)', count: reviewData.counts.commonMistakes },
                      { label: 'بطاقات Quizlet التفاعلية', count: reviewData.counts.flashcards },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF9FE] border border-[#EFEBF9]"
                      >
                        <span className="font-semibold text-[#2D2352]">{row.label}</span>
                        <span
                          className={`font-bold px-2 py-0.5 rounded-full ${
                            row.count > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-100 text-gray-500'
                          }`}
                        >
                          {row.count}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-2 text-[11px] font-bold">
                      <span className="text-amber-700">مسودات بانتظار النشر: {reviewData.counts.drafts}</span>
                      <span className="text-emerald-700">منشور حالياً: {reviewData.counts.published}</span>
                    </div>
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-[#6B628A]">
                    {loadingReview ? 'جارٍ فحص الجاهزية...' : 'اختر كتاباً وفصلاً لعرض الجاهزية.'}
                  </div>
                )}

                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    onClick={handleGenerateChapterSummary}
                    disabled={generatingSummary || !chapterUnitId || chapterUnitId === 'auto'}
                    className="w-full py-2.5 rounded-xl bg-[#F0B775] hover:bg-[#e5a862] text-[#2D2352] font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    {generatingSummary ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    توليد ملخص الفصل وخريطة الوزاريات
                  </button>
                  <button
                    type="button"
                    onClick={handlePublishChapter}
                    disabled={publishingChapter || !textbookId}
                    className="w-full py-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    {publishingChapter ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    اعتماد ونشر الفصل كاملاً للطلاب
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E7E3F3] p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#2D2352]">ملخص الفصل وخريطة الوزاريات</h2>
                  {summaryModelUsed && (
                    <span className="text-[11px] font-semibold text-[#6B628A]">
                      {summaryModelUsed}
                    </span>
                  )}
                </div>
                {summaryMarkdown ? (
                  <div className="bg-[#FAF9FE] border border-[#E7E3F3] rounded-xl p-4 text-sm leading-relaxed">
                    <MathMarkdown content={summaryMarkdown} />
                  </div>
                ) : (
                  <div className="bg-[#FAF9FE] border border-dashed border-[#D8D2EB] rounded-xl p-10 text-center text-xs text-[#6B628A]">
                    اختر فصلاً محدداً واضغط «توليد ملخص الفصل وخريطة الوزاريات» لإنشاء خلاصة مركّزة تظهر تلقائياً في صفحة الطالب.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 4: AI EVOLUTION (ADMIN ONLY) ==================== */}
        {isAdmin && activeTab === 'evolution' && (
          <StudioEvolutionTab textbookId={textbookId} />
        )}
      </div>

      {/* Add Chapter Modal */}
      {showAddChapter && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateChapter}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#2D2352]">إضافة فصل جديد</h3>
              <button
                type="button"
                onClick={() => setShowAddChapter(false)}
                className="p-1 rounded-lg hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4D3C82] mb-1">اسم الفصل</label>
              <input
                required
                value={newChapterTitle}
                onChange={(e) => setNewChapterTitle(e.target.value)}
                placeholder="مثال: الفصل الثاني — القطوع المخروطية"
                className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4D3C82] mb-1">
                رمز الفصل (اختياري)
              </label>
              <input
                value={newChapterCode}
                onChange={(e) => setNewChapterCode(e.target.value)}
                placeholder="CH2"
                className="w-full h-10 rounded-xl border border-[#D8D2EB] px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddChapter(false)}
                className="px-4 py-2 rounded-xl border border-[#D8D2EB] text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingChapter}
                className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5"
              >
                {creatingChapter && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                إنشاء الفصل
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline Edit Modal */}
      {editingKind && editingId && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#F0ECF8] pb-3">
              <h3 className="text-base font-bold text-[#2D2352]">
                تعديل {editingKind === 'exercise' ? 'السؤال والحل' : editingKind === 'flashcard' ? 'البطاقة التعليمية' : 'كتلة الشرح'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingKind(null)}
                className="p-1 rounded-lg hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingKind === 'exercise' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="font-semibold text-[#4D3C82] block mb-1">المسار</label>
                    <select
                      value={editDraft.track}
                      onChange={(e) => setEditDraft({ ...editDraft, track: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2"
                    >
                      <option value="explanation">شرح متدرّج</option>
                      <option value="homework">واجب منزلي</option>
                      <option value="exam">اختبار</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-[#4D3C82] block mb-1">الصعوبة</label>
                    <select
                      value={editDraft.difficulty}
                      onChange={(e) => setEditDraft({ ...editDraft, difficulty: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2"
                    >
                      <option value="easy">سهل</option>
                      <option value="medium">متوسط</option>
                      <option value="hard">صعب</option>
                      <option value="very_hard">متقدم جداً</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-[#4D3C82] block mb-1">المصدر</label>
                    <select
                      value={editDraft.origin}
                      onChange={(e) => setEditDraft({ ...editDraft, origin: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2"
                    >
                      <option value="textbook">منهجي</option>
                      <option value="ministerial">وزاري</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">نص السؤال (Markdown + LaTeX)</label>
                  <textarea
                    rows={3}
                    value={editDraft.statement}
                    onChange={(e) => setEditDraft({ ...editDraft, statement: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D2EB] p-2.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold text-[#4D3C82] block mb-1">الجواب النهائي</label>
                    <input
                      value={editDraft.final_answer}
                      onChange={(e) => setEditDraft({ ...editDraft, final_answer: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#4D3C82] block mb-1">الخطأ الشائع</label>
                    <input
                      value={editDraft.common_mistake}
                      onChange={(e) => setEditDraft({ ...editDraft, common_mistake: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2.5"
                    />
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">خطوات الحل (JSON)</label>
                  <textarea
                    dir="ltr"
                    rows={6}
                    value={editDraft.stepsJson}
                    onChange={(e) => setEditDraft({ ...editDraft, stepsJson: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D2EB] p-2.5 font-mono text-[11px] text-left"
                  />
                </div>
              </div>
            )}

            {editingKind === 'chunk' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">العنوان</label>
                  <input
                    value={editDraft.title}
                    onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2.5"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">المحتوى (Markdown + LaTeX)</label>
                  <textarea
                    rows={7}
                    value={editDraft.content_markdown}
                    onChange={(e) => setEditDraft({ ...editDraft, content_markdown: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D2EB] p-2.5 text-sm"
                  />
                </div>
              </div>
            )}

            {editingKind === 'flashcard' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">الوجه الأمامي (السؤال)</label>
                  <textarea
                    rows={2}
                    value={editDraft.front_prompt}
                    onChange={(e) => setEditDraft({ ...editDraft, front_prompt: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D2EB] p-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">الوجه الخلفي (الجواب)</label>
                  <textarea
                    rows={3}
                    value={editDraft.back_content}
                    onChange={(e) => setEditDraft({ ...editDraft, back_content: e.target.value })}
                    className="w-full rounded-xl border border-[#D8D2EB] p-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#4D3C82] block mb-1">معادلة LaTeX (اختياري)</label>
                  <input
                    dir="ltr"
                    value={editDraft.back_latex}
                    onChange={(e) => setEditDraft({ ...editDraft, back_latex: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#D8D2EB] px-2.5 font-mono text-left"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[#F0ECF8]">
              <button
                type="button"
                onClick={() => setEditingKind(null)}
                className="px-4 py-2 rounded-xl border border-[#D8D2EB] text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit()}
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-[#F3F0FA] text-[#4D3C82] text-xs font-bold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                حفظ التعديلات
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit('published')}
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                حفظ ونشر للطلاب
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default AdminCurriculumStudio;
