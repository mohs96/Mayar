import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { ministerialService, RawImportRow } from '../../services/ministerialService';
import { curriculumService } from '../../services/curriculumService';
import { aiLearningService } from '../../services/aiLearningService';
import { preparePdfForAiExtraction } from '../../lib/pdfExtractionHelper';
import { MinisterialBatch, Chapter, Lesson, MinisterialRound } from '../../types';
import {
  ShieldAlert,
  Upload,
  FileSpreadsheet,
  FileText,
  CheckCircle,
  AlertCircle,
  Loader2,
  ListOrdered,
  Database,
  Sparkles,
  HardDrive,
  ChevronDown,
  ChevronUp,
  Trash2,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';
import { MathMarkdown } from '../ui/MathMarkdown';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';
import { formatSafeDate } from '../../lib/dateUtils';

interface PdfExtractedQuestionDraft extends RawImportRow {
  localId: string;
  included: boolean;
  questionNumberLabel?: string;
  questionType?: 'essay' | 'multiple_choice' | 'numerical';
  suggestedChapterTitle?: string;
  suggestedLessonTitle?: string;
  needsReview?: boolean;
  extractionNotes?: string;
}

const ROUND_LABELS: Record<string, string> = {
  first: 'الدور الأول',
  second: 'الدور الثاني',
  third: 'الدور الثالث',
  preliminary: 'التمهيدي',
  supplementary: 'الدور التكميلي',
};

export function MinisterialImportTab() {
  const [batches, setBatches] = useState<MinisterialBatch[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Import source mode
  const [importMode, setImportMode] = useState<'pdf_ai' | 'excel'>('pdf_ai');

  // Batch metadata form
  const [batchTitle, setBatchTitle] = useState('');
  const [sourceDocumentName, setSourceDocumentName] = useState('');
  const [defaultYear, setDefaultYear] = useState<number>(new Date().getFullYear());
  const [defaultRound, setDefaultRound] = useState<MinisterialRound>('first');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [defaultTopic, setDefaultTopic] = useState('');

  // Excel State
  const [parsedRows, setParsedRows] = useState<RawImportRow[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [isClassifyingAi, setIsClassifyingAi] = useState(false);
  const [enableAiClassification, setEnableAiClassification] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // PDF + Model Solution AI State
  const [questionsPdfFile, setQuestionsPdfFile] = useState<File | null>(null);
  const [solutionsPdfFile, setSolutionsPdfFile] = useState<File | null>(null);
  const [pdfStartPage, setPdfStartPage] = useState<number>(1);
  const [pdfEndPage, setPdfEndPage] = useState<number>(10);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [pdfDrafts, setPdfDrafts] = useState<PdfExtractedQuestionDraft[]>([]);
  const [pdfSummary, setPdfSummary] = useState<string | null>(null);
  const [expandedDraftIds, setExpandedDraftIds] = useState<Record<string, boolean>>({});
  const [drivePickerTarget, setDrivePickerTarget] = useState<'questions' | 'solutions' | null>(null);

  const questionsPdfInputRef = useRef<HTMLInputElement>(null);
  const solutionsPdfInputRef = useRef<HTMLInputElement>(null);

  const [importStatusMessage, setImportStatusMessage] = useState<string | null>(null);
  const [importErrorMessage, setImportErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setIsLoading(true);
    try {
      const [batchesData, chaptersData] = await Promise.all([
        ministerialService.getBatches(),
        curriculumService.getChapters(true),
      ]);
      setBatches(batchesData);
      setChapters(chaptersData);
      if (chaptersData.length > 0) {
        setSelectedChapterId(chaptersData[0].id);
        const lessonLists = await Promise.all(
          chaptersData.map((c) => curriculumService.getLessonsByChapter(c.id, true).catch(() => [] as Lesson[]))
        );
        const combined = lessonLists.flat();
        setAllLessons(combined);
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

  const handleChapterChange = async (chId: string) => {
    setSelectedChapterId(chId);
    try {
      const lsns = await curriculumService.getLessonsByChapter(chId, true);
      setLessons(lsns);
      if (lsns.length > 0) setSelectedLessonId(lsns[0].id);
      else setSelectedLessonId('');
    } catch (e) {
      console.error(e);
    }
  };

  // --- Excel Upload Handlers ---
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        setImportErrorMessage(null);
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(ws);

        const rows: RawImportRow[] = rawJson
          .map((r) => ({
            questionText: r['نص السؤال'] || r['السؤال'] || r['question'] || r['questionText'] || '',
            correctAnswer: r['الجواب'] || r['الحل'] || r['correctAnswer'] || r['answer'] || '',
            solution: r['خطوات الحل'] || r['الحل النموذجي'] || r['solution'] || '',
            topic: r['الموضوع'] || r['الفكرة'] || r['topic'] || '',
            year: r['السنة'] || r['العام'] || r['year'] || defaultYear,
            round: r['الدور'] || r['round'] || defaultRound,
            difficulty: r['الصعوبة'] || r['difficulty'] || 'medium',
            options: r['الخيارات'] || r['options'] || '',
            sourceReference: r['المصدر'] || r['المرجع'] || file.name,
          }))
          .filter((r) => r.questionText.trim().length > 0);

        setParsedRows(rows);
        setSourceDocumentName(file.name);
        if (!batchTitle.trim()) {
          setBatchTitle(file.name.replace(/\.[^/.]+$/, ''));
        }
        setImportStatusMessage(`تمت قراءة ${rows.length} سؤال وزاري بنجاح من الملف.`);
      } catch (err: any) {
        setImportErrorMessage('تعذر قراءة ملف الإكسل: ' + (err?.message || 'صيغة غير صالحة'));
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleDownloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['نص السؤال', 'الجواب', 'خطوات الحل', 'الموضوع', 'السنة', 'الدور', 'الصعوبة', 'الخيارات', 'المصدر'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'الأسئلة الوزارية');
    XLSX.writeFile(wb, 'miyar_ministerial_template.xlsx');
    setImportErrorMessage(null);
    setImportStatusMessage('تم تنزيل قالب Excel الرسمي الفارغ لتعبئة الأسئلة الوزارية.');
  };

  const handleExecuteImport = async () => {
    setImportErrorMessage(null);
    if (parsedRows.length === 0) {
      setImportErrorMessage('لا توجد أسئلة جاهزة للاستيراد. يرجى رفع ملف إكسل أولاً.');
      return;
    }

    setIsImporting(true);
    setImportStatusMessage(null);
    try {
      let finalRows = [...parsedRows];

      if (enableAiClassification) {
        setIsClassifyingAi(true);
        setImportStatusMessage('جاري تحليل وتصنيف الأسئلة بالذكاء الاصطناعي وكشف التكرار...');

        const existingBankContext = parsedRows.slice(0, 15).map((r, i) => ({
          id: `batch_row_${i}`,
          questionText: r.questionText,
        }));

        finalRows = await Promise.all(
          parsedRows.map(async (row) => {
            try {
              const aiResult = await aiLearningService.classifyMinisterialQuestion({
                questionText: row.questionText,
                existingQuestions: existingBankContext,
                availableChapters: chapters.map((c) => ({ id: c.id, title: c.title })),
                availableLessons: allLessons.map((l) => ({ id: l.id, title: l.title, chapterId: l.chapterId })),
              });

              return {
                ...row,
                topic: row.topic || aiResult.topic,
                difficulty: row.difficulty || aiResult.difficulty,
                aiClassification: aiResult,
                aiClassificationStatus: 'pending' as const,
                duplicateInfo: aiResult.duplicateMatch,
              };
            } catch (err) {
              console.warn('AI classification skipped for row:', row.questionText.slice(0, 30), err);
              return row;
            }
          })
        );
        setIsClassifyingAi(false);
      }

      setImportStatusMessage('جاري حفظ الأسئلة في قاعدة البيانات بصفتها مسودات قيد المراجعة...');

      const batchId = await ministerialService.createBatch({
        title: batchTitle.trim() || `دفعة وزاريات ${defaultYear}`,
        sourceDocumentName: sourceDocumentName.trim() || 'ملف استيراد وزاري',
        year: defaultYear,
        round: defaultRound,
        chapterId: selectedChapterId || undefined,
        unitId: undefined,
        totalQuestions: finalRows.length,
        importedQuestions: 0,
        status: 'review',
      });

      const result = await ministerialService.importQuestions(batchId, finalRows, {
        chapterId: selectedChapterId || undefined,
        lessonId: selectedLessonId || undefined,
        topic: defaultTopic || undefined,
        year: defaultYear,
        round: defaultRound,
      });

      setImportStatusMessage(
        enableAiClassification
          ? `اكتمل الاستيراد وتصنيف الذكاء الاصطناعي بنجاح! تم تجهيز ${result.successCount} سؤالاً للمراجعة والاعتماد في تبويب (مقترحات الذكاء الاصطناعي).`
          : `اكتمل الاستيراد بنجاح! تم حفظ وتوثيق ${result.successCount} سؤال وزاري.`
      );
      setParsedRows([]);
      const updatedBatches = await ministerialService.getBatches();
      setBatches(updatedBatches);
    } catch (err: any) {
      setImportErrorMessage('فشل الاستيراد: ' + (err?.message || 'خطأ غير متوقع'));
    } finally {
      setIsImporting(false);
      setIsClassifyingAi(false);
    }
  };

  // --- PDF + Model Solutions AI Extraction Handlers ---
  const handleSelectPdfFile = (target: 'questions' | 'solutions', file: File | null) => {
    setImportErrorMessage(null);
    if (!file) return;
    if (target === 'questions') {
      setQuestionsPdfFile(file);
      if (!sourceDocumentName.trim()) setSourceDocumentName(file.name);
      if (!batchTitle.trim()) setBatchTitle(file.name.replace(/\.pdf$/i, ''));
      setImportStatusMessage(`تم تجهيز ملف الأسئلة الوزارية "${file.name}".`);
    } else {
      setSolutionsPdfFile(file);
      if (!sourceDocumentName.trim()) setSourceDocumentName(file.name);
      if (!batchTitle.trim()) setBatchTitle(file.name.replace(/\.pdf$/i, ''));
      setImportStatusMessage(`تم تجهيز ملف الحلول النموذجية "${file.name}".`);
    }
  };

  const handleExtractFromPdfsWithAi = async () => {
    setImportErrorMessage(null);
    setImportStatusMessage(null);
    setPdfSummary(null);

    if (!questionsPdfFile && !solutionsPdfFile) {
      setImportErrorMessage('يرجى رفع ملف PDF للأسئلة الوزارية أو الحلول النموذجية (من الجهاز أو Google Drive).');
      return;
    }

    setIsExtractingPdf(true);
    try {
      const startP = Math.max(1, Number(pdfStartPage) || 1);
      const endP = Math.max(startP, Number(pdfEndPage) || startP + 9);

      const [preparedQuestions, preparedSolutions] = await Promise.all([
        questionsPdfFile
          ? preparePdfForAiExtraction(questionsPdfFile, {
              startPage: startP,
              endPage: endP,
              maxPages: 12,
              maxRenderedImages: 8,
              alwaysRenderMathImages: true,
            })
          : Promise.resolve(undefined),
        solutionsPdfFile
          ? preparePdfForAiExtraction(solutionsPdfFile, {
              startPage: startP,
              endPage: endP,
              maxPages: 12,
              maxRenderedImages: 8,
              alwaysRenderMathImages: true,
            })
          : Promise.resolve(undefined),
      ]);

      const extracted = await aiLearningService.extractMinisterialFromPdfs({
        questionsFile: preparedQuestions,
        solutionsFile: preparedSolutions,
        defaultYear,
        defaultRound,
        subjectName: 'الرياضيات',
        gradeLabel: 'السادس الإعدادي العلمي',
        availableChapters: chapters.map((c) => ({ id: c.id, title: c.title })),
        availableLessons: allLessons.map((l) => ({ id: l.id, title: l.title, chapterId: l.chapterId })),
      });

      if (!extracted.questions || extracted.questions.length === 0) {
        setImportErrorMessage(
          'لم يتم العثور على أسئلة رياضية واضحة في هذا النطاق من الصفحات. جرب التحقق من نطاق الصفحات أو وضوح المسح الضوئي.'
        );
        return;
      }

      if (extracted.detectedYear > 1990) {
        setDefaultYear(extracted.detectedYear);
      }

      const drafts: PdfExtractedQuestionDraft[] = extracted.questions.map((q, idx) => {
        // Resolve chapterId from AI suggestion or default
        const matchedChapter =
          chapters.find((c) => c.id === q.suggestedChapterId) ||
          chapters.find((c) => q.suggestedChapterTitle && c.title.includes(q.suggestedChapterTitle)) ||
          chapters.find((c) => c.id === selectedChapterId);

        const matchedLesson =
          allLessons.find((l) => l.id === q.suggestedLessonId) ||
          allLessons.find((l) => q.suggestedLessonTitle && l.title.includes(q.suggestedLessonTitle)) ||
          (selectedLessonId ? allLessons.find((l) => l.id === selectedLessonId) : undefined);

        return {
          localId: `pdf_q_${Date.now()}_${idx}`,
          included: true,
          questionNumberLabel: q.questionNumberLabel || `س${idx + 1}`,
          year: q.year || defaultYear,
          round: q.round || defaultRound,
          marks: q.marks || 10,
          chapterId: matchedChapter?.id || selectedChapterId || '',
          lessonId: matchedLesson?.id || selectedLessonId || '',
          suggestedChapterTitle: matchedChapter?.title || q.suggestedChapterTitle,
          suggestedLessonTitle: matchedLesson?.title || q.suggestedLessonTitle,
          topic: q.topic || defaultTopic || 'الرياضيات الوزارية',
          questionText: q.questionText,
          questionType: q.questionType,
          options: q.options && q.options.length > 0 ? JSON.stringify(q.options) : '',
          correctAnswer: q.correctAnswer,
          solution: q.solution,
          difficulty: q.difficulty,
          sourceReference: `${questionsPdfFile?.name || ''}${solutionsPdfFile ? ` + ${solutionsPdfFile.name}` : ''}`.trim() || 'ملف PDF وزاري',
          needsReview: q.needsReview,
          extractionNotes: q.extractionNotes,
        };
      });

      setPdfDrafts(drafts);
      setPdfSummary(extracted.documentSummary || null);
      // Expand first 2 drafts by default so user immediately sees the KaTeX equations & step-by-step solutions
      const initExpanded: Record<string, boolean> = {};
      drafts.slice(0, 2).forEach((d) => {
        initExpanded[d.localId] = true;
      });
      setExpandedDraftIds(initExpanded);

      setImportStatusMessage(
        `تم استخلاص ${drafts.length} سؤالاً وزارياً بمعادلات LaTeX وحلولها النموذجية التفصيلية بنجاح! راجعها أدناه ثم احفظها.`
      );
    } catch (err: any) {
      setImportErrorMessage(err?.message || 'تعذر استخلاص الأسئلة من ملفات PDF.');
    } finally {
      setIsExtractingPdf(false);
    }
  };

  const handleSavePdfDrafts = async (publishImmediately: boolean) => {
    const selected = pdfDrafts.filter((d) => d.included && d.questionText.trim());
    if (selected.length === 0) {
      setImportErrorMessage('يرجى تحديد سؤال واحد على الأقل للحفظ.');
      return;
    }

    setIsImporting(true);
    setImportErrorMessage(null);
    setImportStatusMessage(
      publishImmediately
        ? 'جاري حفظ ونشر الأسئلة الوزارية والحلول النموذجية مباشرة للطلاب...'
        : 'جاري حفظ الأسئلة الوزارية في قاعدة البيانات كمسودات للمراجعة...'
    );

    try {
      const batchId = await ministerialService.createBatch({
        title: batchTitle.trim() || `دفعة PDF وزاري ${defaultYear}`,
        sourceDocumentName:
          sourceDocumentName.trim() ||
          questionsPdfFile?.name ||
          solutionsPdfFile?.name ||
          'أرشيف PDF وزاري',
        year: defaultYear,
        round: defaultRound,
        chapterId: selectedChapterId || undefined,
        unitId: undefined,
        totalQuestions: selected.length,
        importedQuestions: 0,
        status: publishImmediately ? 'published' : 'review',
      });

      const rowsToSave: RawImportRow[] = selected.map((d) => ({
        year: d.year,
        round: d.round,
        marks: d.marks,
        chapterId: d.chapterId || selectedChapterId || undefined,
        lessonId: d.lessonId || selectedLessonId || undefined,
        topic: d.topic,
        questionText: d.questionText,
        options: d.options,
        correctAnswer: d.correctAnswer,
        solution: d.solution,
        difficulty: d.difficulty,
        sourceReference: d.sourceReference,
      }));

      const res = await ministerialService.importQuestions(batchId, rowsToSave, {
        chapterId: selectedChapterId || undefined,
        lessonId: selectedLessonId || undefined,
        topic: defaultTopic || undefined,
        year: defaultYear,
        round: defaultRound,
        publishImmediately,
      });

      setImportStatusMessage(
        publishImmediately
          ? `تم نشر ${res.successCount} سؤالاً وزارياً وحلولها النموذجية للطلاب في بنك الأسئلة وأرشيف الوزاريات بنجاح!`
          : `تم حفظ ${res.successCount} سؤالاً وزارياً كمسودات للمراجعة والاعتماد بنجاح.`
      );
      setPdfDrafts([]);
      setPdfSummary(null);
      const updatedBatches = await ministerialService.getBatches();
      setBatches(updatedBatches);
    } catch (err: any) {
      setImportErrorMessage('فشل حفظ الدفعة: ' + (err?.message || 'خطأ غير متوقع'));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 to-teal-900 text-white p-6 rounded-2xl shadow-lg flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/20 px-3 py-1 rounded-full text-xs font-bold mb-2">
            <ShieldAlert className="w-3.5 h-3.5" />
            نظام استخلاص وتوثيق الأسئلة الوزارية والحلول النموذجية (AI + Drive)
          </div>
          <h2 className="text-2xl font-black font-cairo">استيراد الأسئلة الوزارية والحلول النموذجية</h2>
          <p className="text-emerald-100 text-xs sm:text-sm mt-1 max-w-2xl">
            ارفع ملفات PDF للأسئلة الوزارية والحلول النموذجية الكاملة (أو استوردها من Google Drive)، ليقوم الذكاء الاصطناعي باستخلاص المعادلات المعقدة بصيغة LaTeX وربط الحلول بالفصول والدروس تلقائياً.
          </p>
        </div>
      </div>

      {importErrorMessage && (
        <div className="p-4 bg-danger-50 border border-danger-200 text-danger-800 rounded-xl flex items-center gap-2 text-sm font-bold">
          <AlertCircle className="w-5 h-5 text-danger-600 shrink-0" />
          <span>{importErrorMessage}</span>
        </div>
      )}

      {importStatusMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl flex items-center gap-2 text-sm font-bold">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{importStatusMessage}</span>
        </div>
      )}

      {/* Import Settings & Source Container */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <h3 className="text-lg font-bold font-cairo text-slate-900 flex items-center gap-2">
            <Upload className="w-5 h-5 text-emerald-700" />
            إعداد دفعة الاستيراد الوزارية (Ministerial Batch)
          </h3>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setImportMode('pdf_ai')}
              className={cn(
                'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5',
                importMode === 'pdf_ai'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Sparkles className="w-3.5 h-3.5" />
              ملفات PDF + الحلول النموذجية (AI)
            </button>
            <button
              type="button"
              onClick={() => setImportMode('excel')}
              className={cn(
                'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5',
                importMode === 'excel'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              ملف Excel / CSV
            </button>
          </div>
        </div>

        {/* Shared Batch Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">عنوان الدفعة:</label>
            <Input
              value={batchTitle}
              onChange={(e) => setBatchTitle(e.target.value)}
              placeholder="مثلاً: وزاريات التفاضل والتكامل 2024"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">اسم الملف أو المصدر:</label>
            <Input
              value={sourceDocumentName}
              onChange={(e) => setSourceDocumentName(e.target.value)}
              placeholder="دفتر الفحص الوزاري / الأجوبة النموذجية"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">السنة الافتراضية:</label>
            <Input
              type="number"
              value={defaultYear}
              onChange={(e) => setDefaultYear(Number(e.target.value))}
              placeholder="2024"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الدور الامتحاني الافتراضي:</label>
            <select
              value={defaultRound}
              onChange={(e: any) => setDefaultRound(e.target.value)}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              <option value="first">الدور الأول</option>
              <option value="second">الدور الثاني</option>
              <option value="third">الدور الثالث</option>
              <option value="preliminary">التمهيدي</option>
              <option value="supplementary">الدور التكميلي</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الفصل المنهجي الافتراضي:</label>
            <select
              value={selectedChapterId}
              onChange={(e) => handleChapterChange(e.target.value)}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الدرس الافتراضي (اختياري):</label>
            <select
              value={selectedLessonId}
              onChange={(e) => setSelectedLessonId(e.target.value)}
              className="w-full text-xs sm:text-sm border border-slate-200 rounded-xl p-2.5 bg-slate-50"
            >
              <option value="">حسب التصنيف التلقائي لكل سؤال</option>
              {lessons.map((lsn) => (
                <option key={lsn.id} value={lsn.id}>
                  {lsn.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Mode 1: Smart PDF + Official Model Solutions AI Extractor */}
        {importMode === 'pdf_ai' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Questions PDF Box */}
              <div className="border-2 border-dashed border-emerald-200 hover:border-emerald-400 bg-emerald-50/20 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                    <FileText className="w-5 h-5 text-emerald-700" />
                    1. ملف الأسئلة الوزارية (PDF)
                  </div>
                  {questionsPdfFile && (
                    <button
                      type="button"
                      onClick={() => setQuestionsPdfFile(null)}
                      className="text-xs text-rose-600 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> إزالة
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  يمكن أن يحتوي على الأسئلة فقط أو الأسئلة والحلول النموذجية معاً في ملف واحد.
                </p>
                {questionsPdfFile ? (
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-emerald-900 truncate">
                    ✓ {questionsPdfFile.name} ({Math.max(1, Math.round(questionsPdfFile.size / 1024))} KB)
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => questionsPdfInputRef.current?.click()}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" /> رفع من الجهاز
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDrivePickerTarget('questions')}
                    className="gap-1.5 text-xs border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                  >
                    <HardDrive className="w-3.5 h-3.5" /> استيراد من Google Drive
                  </Button>
                  <input
                    type="file"
                    ref={questionsPdfInputRef}
                    accept=".pdf,application/pdf"
                    onChange={(e) => handleSelectPdfFile('questions', e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Solutions PDF Box */}
              <div className="border-2 border-dashed border-indigo-200 hover:border-indigo-400 bg-indigo-50/20 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                    <Sparkles className="w-5 h-5 text-indigo-600" />
                    2. ملف الحلول النموذجية الكاملة (PDF - اختياري)
                  </div>
                  {solutionsPdfFile && (
                    <button
                      type="button"
                      onClick={() => setSolutionsPdfFile(null)}
                      className="text-xs text-rose-600 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> إزالة
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  إذا كانت الأجوبة النموذجية في ملف منفصل، أرفقه هنا ليطابق الذكاء الاصطناعي كل سؤال بحله الكامل خطوة بخطوة.
                </p>
                {solutionsPdfFile ? (
                  <div className="p-2.5 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-indigo-900 truncate">
                    ✓ {solutionsPdfFile.name} ({Math.max(1, Math.round(solutionsPdfFile.size / 1024))} KB)
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => solutionsPdfInputRef.current?.click()}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-1.5 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" /> رفع ملف الحلول
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDrivePickerTarget('solutions')}
                    className="gap-1.5 text-xs border-indigo-300 text-indigo-800 hover:bg-indigo-50"
                  >
                    <HardDrive className="w-3.5 h-3.5" /> من Google Drive
                  </Button>
                  <input
                    type="file"
                    ref={solutionsPdfInputRef}
                    accept=".pdf,application/pdf"
                    onChange={(e) => handleSelectPdfFile('solutions', e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </div>
              </div>
            </div>

            {/* Page Range & Extract Trigger */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">من صفحة PDF:</label>
                  <Input
                    type="number"
                    min={1}
                    value={pdfStartPage}
                    onChange={(e) => setPdfStartPage(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">إلى صفحة PDF:</label>
                  <Input
                    type="number"
                    min={pdfStartPage}
                    value={pdfEndPage}
                    onChange={(e) => setPdfEndPage(Math.max(pdfStartPage, Number(e.target.value) || pdfStartPage))}
                    className="w-24 text-xs"
                  />
                </div>
                <p className="text-[11px] text-slate-500 max-w-xs leading-relaxed">
                  يُعالج حتى 12 صفحة في الدفعة الواحدة لضمان دقة قراءة المعادلات المعقدة والتكاملات والكسور دون انتهاء المهلة.
                </p>
              </div>

              <Button
                type="button"
                onClick={handleExtractFromPdfsWithAi}
                disabled={isExtractingPdf || (!questionsPdfFile && !solutionsPdfFile)}
                className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-2 text-xs px-6 shrink-0"
              >
                {isExtractingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    جاري سحب الأسئلة والحلول بصيغة LaTeX...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    استخلاص الأسئلة والحلول النموذجية تلقائياً
                  </>
                )}
              </Button>
            </div>

            {/* Extracted PDF Questions Review */}
            {pdfDrafts.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50/60 border border-emerald-200 rounded-xl p-4">
                  <div className="space-y-1">
                    <h4 className="font-bold text-slate-900 font-cairo flex items-center gap-2 text-sm">
                      <ListOrdered className="w-4 h-4 text-emerald-700" />
                      الأسئلة والحلول المستخلصة من PDF ({pdfDrafts.filter((d) => d.included).length} / {pdfDrafts.length} محددة)
                    </h4>
                    {pdfSummary && <p className="text-xs text-slate-600">{pdfSummary}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleSavePdfDrafts(false)}
                      disabled={isImporting}
                      className="text-xs font-bold gap-1.5 border-slate-300"
                    >
                      {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
                      حفظ كمسودة للمراجعة
                    </Button>
                    <Button
                      type="button"
                      onClick={() => handleSavePdfDrafts(true)}
                      disabled={isImporting}
                      className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold gap-1.5"
                    >
                      {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                      اعتماد ونشر مباشرة للطلاب
                    </Button>
                  </div>
                </div>

                <div className="space-y-3 max-h-[650px] overflow-y-auto pr-1">
                  {pdfDrafts.map((draft, idx) => {
                    const isExpanded = Boolean(expandedDraftIds[draft.localId]);
                    return (
                      <div
                        key={draft.localId}
                        className={cn(
                          'border rounded-2xl p-4 space-y-3 transition-all',
                          draft.included ? 'bg-white border-slate-200 shadow-xs' : 'bg-slate-50 border-slate-200 opacity-60'
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              type="checkbox"
                              checked={draft.included}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setPdfDrafts((prev) =>
                                  prev.map((item) =>
                                    item.localId === draft.localId ? { ...item, included: checked } : item
                                  )
                                );
                              }}
                              className="w-4 h-4 rounded text-emerald-700"
                            />
                            <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-slate-900 text-white">
                              #{idx + 1} {draft.questionNumberLabel || ''}
                            </span>
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900">
                              وزاري {draft.year} — {ROUND_LABELS[String(draft.round || 'first')] || draft.round}
                            </span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-primary-50 text-primary-800">
                              {draft.marks || 10} درجة
                            </span>
                            {draft.needsReview && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> يحتاج مراجعة
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <select
                              value={draft.chapterId || ''}
                              onChange={(e) => {
                                const chId = e.target.value;
                                setPdfDrafts((prev) =>
                                  prev.map((item) =>
                                    item.localId === draft.localId ? { ...item, chapterId: chId } : item
                                  )
                                );
                              }}
                              className="text-[11px] border border-slate-200 rounded-lg px-2 py-1 bg-slate-50"
                            >
                              <option value="">اختر الفصل...</option>
                              {chapters.map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  {ch.title}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDraftIds((prev) => ({
                                  ...prev,
                                  [draft.localId]: !prev[draft.localId],
                                }))
                              }
                              className="text-xs font-bold text-indigo-700 hover:underline flex items-center gap-1"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              {isExpanded ? 'إخفاء الحل' : 'عرض الحل النموذجي'}
                            </button>
                          </div>
                        </div>

                        {draft.extractionNotes && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                            ملاحظة الاستخلاص: {draft.extractionNotes}
                          </p>
                        )}

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                          <MathMarkdown content={draft.questionText} className="prose-sm text-slate-900" />
                        </div>

                        {isExpanded && (
                          <div className="p-4 bg-emerald-50/40 rounded-xl border border-emerald-200 space-y-2">
                            <div className="text-xs font-bold text-emerald-900 flex items-center justify-between flex-wrap gap-2">
                              <span>الحل النموذجي المفصل:</span>
                              <span className="bg-white px-2.5 py-1 rounded-lg border border-emerald-200">
                                الجواب النهائي: <MathMarkdown inline content={draft.correctAnswer} />
                              </span>
                            </div>
                            <MathMarkdown content={draft.solution} className="prose-sm text-slate-800" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 2: Existing Excel / CSV Upload Section */}
        {importMode === 'excel' && (
          <>
            <div className="border-2 border-dashed border-emerald-200 hover:border-emerald-400 bg-emerald-50/20 rounded-2xl p-6 text-center space-y-3">
              <FileSpreadsheet className="w-10 h-10 text-emerald-600 mx-auto" />
              <div>
                <p className="text-sm font-bold text-slate-900">اختر ملف إكسل (.xlsx, .xls, .csv) لاستيراد الأسئلة</p>
                <p className="text-xs text-slate-500 mt-1">
                  الأعمدة المدعومة: "نص السؤال"، "الجواب"، "خطوات الحل"، "الموضوع"، "السنة"، "الدور"
                </p>
              </div>
              <div className="flex justify-center gap-3 pt-2">
                <Button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-2 text-xs"
                >
                  <Upload className="w-4 h-4" /> اختيار ملف من الجهاز
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDownloadTemplate}
                  className="text-xs text-slate-700 border-slate-300"
                >
                  تنزيل قالب Excel الرسمي
                </Button>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                />
              </div>
            </div>

            {parsedRows.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <h4 className="font-bold text-slate-900 font-cairo flex items-center gap-2">
                    <ListOrdered className="w-4 h-4 text-emerald-600" />
                    معاينة الأسئلة قبل الاستيراد ({parsedRows.length} سؤال)
                  </h4>
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-2 cursor-pointer bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800">
                      <input
                        type="checkbox"
                        checked={enableAiClassification}
                        onChange={(e) => setEnableAiClassification(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      تفعيل التصنيف التلقائي وكشف التكرار (AI)
                    </label>

                    <Button
                      onClick={handleExecuteImport}
                      disabled={isImporting || isClassifyingAi}
                      className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-2 text-xs px-6"
                    >
                      {isImporting || isClassifyingAi ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {isClassifyingAi ? 'جاري التحليل الذكي...' : 'جاري الحفظ والتوثيق...'}
                        </>
                      ) : (
                        <>
                          <Database className="w-4 h-4" />
                          بدء استيراد وحفظ الدفعة
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-96 border border-slate-200 rounded-xl">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="p-3">#</th>
                        <th className="p-3">نص السؤال</th>
                        <th className="p-3">الموضوع</th>
                        <th className="p-3">السنة والدور</th>
                        <th className="p-3">الحل / الجواب</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.map((r, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="p-3 font-mono font-bold text-slate-500">{i + 1}</td>
                          <td className="p-3 font-medium text-slate-900 max-w-md">
                            <MathMarkdown inline content={r.questionText} />
                          </td>
                          <td className="p-3 text-slate-600">{r.topic || defaultTopic || 'عام'}</td>
                          <td className="p-3 whitespace-nowrap">
                            <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-mono font-bold">
                              {r.year || defaultYear} ({r.round || defaultRound})
                            </span>
                          </td>
                          <td className="p-3 text-slate-600 max-w-xs">
                            <MathMarkdown inline content={r.correctAnswer} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Batches History List */}
      <div className="space-y-4">
        <h3 className="text-lg font-bold font-cairo text-slate-900 flex items-center gap-2">
          <Database className="w-5 h-5 text-emerald-700" />
          سجل دفعات الاستيراد الوزاري ({batches.length})
        </h3>

        {isLoading ? (
          <div className="p-8 text-center text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-600 mb-2" />
            جاري تحميل الدفعات...
          </div>
        ) : batches.length === 0 ? (
          <Card className="text-center py-10 text-slate-500 text-sm">
            لا توجد دفعات مستوردة سابقة.
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {batches.map((b) => (
              <Card key={b.id} className="border border-slate-200 shadow-sm p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900 font-cairo">{b.title}</span>
                  <span
                    className={cn(
                      'text-[10px] font-bold px-2 py-0.5 rounded-full',
                      b.status === 'published'
                        ? 'bg-emerald-600 text-white'
                        : b.status === 'approved'
                        ? 'bg-blue-600 text-white'
                        : b.status === 'review'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-600 text-white'
                    )}
                  >
                    {b.status}
                  </span>
                </div>
                <div className="text-xs text-slate-600 flex items-center gap-4">
                  <span>المصدر: {b.sourceDocumentName}</span>
                  <span>
                    الأسئلة: {b.importedQuestions} / {b.totalQuestions}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  تاريخ الدفعة: {formatSafeDate(b.createdAt, 'ar-IQ', '—')}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <GoogleDrivePickerModal
        isOpen={drivePickerTarget !== null}
        onClose={() => setDrivePickerTarget(null)}
        mode="single"
        title={
          drivePickerTarget === 'solutions'
            ? 'اختيار ملف الحلول النموذجية من Google Drive'
            : 'اختيار ملف الأسئلة الوزارية من Google Drive'
        }
        subtitle="سيتم تنزيل ملف PDF مباشرة داخل المتصفح وتحليله بالذكاء الاصطناعي لاستخراج المعادلات والحلول النموذجية"
        onFilesImported={(files) => {
          if (files[0] && drivePickerTarget) {
            handleSelectPdfFile(drivePickerTarget, files[0]);
          }
          setDrivePickerTarget(null);
        }}
      />
    </div>
  );
}
