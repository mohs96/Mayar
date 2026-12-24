import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Upload,
  FileText,
  BookOpen,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ExternalLink,
  Rocket,
  Plus,
  Trash2,
  Layers,
  Award,
  Clock,
  ChevronRight,
} from 'lucide-react';
import {
  aiLearningService,
  PipelineBlueprintChapter,
} from '../../services/aiLearningService';
import { curriculumService } from '../../services/curriculumService';
import { textbookService } from '../../services/textbookService';
import { questionBankService } from '../../services/questionBankService';
import { flashcardService } from '../../services/flashcardService';
import { preparePdfForAiExtraction } from '../../lib/pdfExtractionHelper';
import type {
  Chapter,
  Unit,
  Lesson,
  Textbook,
  TextbookPage,
  FlashcardCategory,
} from '../../types';
import { Button, cn } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';

type LessonQueueStage =
  | 'queued'
  | 'extracting'
  | 'writing'
  | 'linking'
  | 'ready'
  | 'failed';

interface ExtractedMinisterialItem {
  id: string;
  year: number;
  round: string;
  marks: number;
  questionText: string;
  questionType: 'essay' | 'multiple_choice' | 'numerical';
  options: string[];
  correctAnswer: string;
  solution: string;
  topic: string;
  suggestedChapterId?: string;
  suggestedLessonId?: string;
  suggestedLessonTitle?: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  assignedQueueKey?: string;
}

interface QueueLessonItem {
  key: string;
  chapterTitle: string;
  chapterId: string;
  unitId: string;
  lessonTitle: string;
  existingLessonId?: string;
  pageStart: number;
  pageEnd: number;
  keyTopics: string[];
  estimatedMinutes: number;
  difficulty: 'easy' | 'medium' | 'hard';
  stage: LessonQueueStage;
  error?: string;
  savedLessonId?: string;
  savedStatus?: 'draft' | 'published';
  savedQuestionsCount?: number;
  savedMinisterialsCount?: number;
  savedFlashcardsCount?: number;
}

const STAGE_META: Record<
  LessonQueueStage,
  { label: string; badgeClass: string }
> = {
  queued: {
    label: 'في الانتظار',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  extracting: {
    label: 'استخراج النص',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  writing: {
    label: 'كتابة الأمثلة والشرح',
    badgeClass: 'bg-primary-50 text-primary-700 border-primary-200',
  },
  linking: {
    label: 'ربط الوزاريات والبطاقات',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  ready: {
    label: 'جاهز',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  failed: {
    label: 'فشل',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

const VALID_FLASHCARD_CATEGORIES = new Set<string>([
  'common_mistake',
  'critical_note',
  'exam_warning',
  'must_remember_idea',
  'formula_trap',
  'sign_error',
  'missing_constant',
  'simplification_trap',
  'domain_error',
  'formula_confusion',
  'other',
]);

function normalizeTextForMatch(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function AutonomousCurriculumStudio() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [unitsByChapter, setUnitsByChapter] = useState<Record<string, Unit[]>>({});
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [textbooks, setTextbooks] = useState<Textbook[]>([]);
  const [indexedPages, setIndexedPages] = useState<TextbookPage[]>([]);

  // Step 1: Inputs (Upload Once)
  const [textbookSourceMode, setTextbookSourceMode] = useState<'indexed' | 'pdf'>('indexed');
  const [selectedTextbookId, setSelectedTextbookId] = useState('');
  const [targetChapterId, setTargetChapterId] = useState('');
  const [targetUnitId, setTargetUnitId] = useState('');
  const [textbookPdf, setTextbookPdf] = useState<File | null>(null);
  const [blueprintStartPage, setBlueprintStartPage] = useState(1);
  const [blueprintEndPage, setBlueprintEndPage] = useState(6);

  const [ministerialQuestionsPdf, setMinisterialQuestionsPdf] = useState<File | null>(null);
  const [ministerialSolutionsPdf, setMinisterialSolutionsPdf] = useState<File | null>(null);
  const [ministerialPagesStart, setMinisterialPagesStart] = useState(1);
  const [ministerialPagesEnd, setMinisterialPagesEnd] = useState(4);
  const [ministerialDefaultYear, setMinisterialDefaultYear] = useState('');
  const [ministerialDefaultRound, setMinisterialDefaultRound] = useState('first');
  const [generateFlashcards, setGenerateFlashcards] = useState(true);
  const [practicePerLesson, setPracticePerLesson] = useState(4);

  const textbookInputRef = useRef<HTMLInputElement>(null);
  const minQInputRef = useRef<HTMLInputElement>(null);
  const minSInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Blueprint & Extracted Ministerials
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatusText, setAnalyzeStatusText] = useState('');
  const [blueprintSummary, setBlueprintSummary] = useState('');
  const [queueItems, setQueueItems] = useState<QueueLessonItem[]>([]);
  const [extractedMinisterials, setExtractedMinisterials] = useState<ExtractedMinisterialItem[]>([]);

  // Step 3 & 4: Queue Execution & Publishing
  const [isQueueRunning, setIsQueueRunning] = useState(false);
  const pauseRequestedRef = useRef(false);
  const [isPublishingAll, setIsPublishingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      setIsLoadingMeta(true);
      try {
        const [chs, tbs] = await Promise.all([
          curriculumService.getChapters(true),
          textbookService.getTextbooks({ includeUnpublished: true }),
        ]);
        if (!active) return;
        setChapters(chs);
        setTextbooks(tbs);
        if (chs.length > 0) setTargetChapterId(chs[0].id);
        if (tbs.length > 0) setSelectedTextbookId(tbs[0].id);

        const unitsMap: Record<string, Unit[]> = {};
        const collectedLessons: Lesson[] = [];
        for (const ch of chs.slice(0, 12)) {
          try {
            const uList = await curriculumService.getUnits(ch.id, true);
            unitsMap[ch.id] = uList;
            for (const u of uList.slice(0, 10)) {
              const lList = await curriculumService.getLessons(u.id, true).catch(() => []);
              collectedLessons.push(...lList);
            }
          } catch {
            unitsMap[ch.id] = [];
          }
        }
        if (!active) return;
        setUnitsByChapter(unitsMap);
        setAllLessons(collectedLessons);
        if (chs[0] && unitsMap[chs[0].id]?.[0]) {
          setTargetUnitId(unitsMap[chs[0].id][0].id);
        }
      } catch (err) {
        console.error('Autonomous Studio init error:', err);
      } finally {
        if (active) setIsLoadingMeta(false);
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedTextbookId) {
      setIndexedPages([]);
      return;
    }
    textbookService
      .getTextbookPages(selectedTextbookId, { includeUnpublished: true })
      .then((pgs) => setIndexedPages(pgs))
      .catch(() => setIndexedPages([]));
  }, [selectedTextbookId]);

  const availableUnitsForTarget = useMemo(
    () => (targetChapterId ? unitsByChapter[targetChapterId] || [] : []),
    [targetChapterId, unitsByChapter]
  );

  useEffect(() => {
    if (!targetChapterId) return;
    const list = unitsByChapter[targetChapterId] || [];
    if (!list.some((u) => u.id === targetUnitId)) {
      setTargetUnitId(list[0]?.id || '');
    }
  }, [targetChapterId, targetUnitId, unitsByChapter]);

  const assignMinisterialsToQueue = (
    items: ExtractedMinisterialItem[],
    queue: QueueLessonItem[]
  ): ExtractedMinisterialItem[] => {
    return items.map((m) => {
      if (m.suggestedLessonId) {
        const direct = queue.find((q) => q.existingLessonId === m.suggestedLessonId);
        if (direct) return { ...m, assignedQueueKey: direct.key };
      }
      const normTopic = normalizeTextForMatch(m.suggestedLessonTitle || m.topic);
      if (normTopic) {
        const byTitle = queue.find((q) => {
          const ql = normalizeTextForMatch(q.lessonTitle);
          return ql.includes(normTopic) || normTopic.includes(ql);
        });
        if (byTitle) return { ...m, assignedQueueKey: byTitle.key };
      }
      if (m.suggestedChapterId) {
        const byChapter = queue.find((q) => q.chapterId === m.suggestedChapterId);
        if (byChapter) return { ...m, assignedQueueKey: byChapter.key };
      }
      return { ...m, assignedQueueKey: queue[0]?.key };
    });
  };

  const handleAnalyzeAndBlueprint = async () => {
    setFeedback(null);
    if (textbookSourceMode === 'indexed' && indexedPages.length === 0) {
      setFeedback({
        type: 'error',
        text: 'الكتاب المحدد لا يحتوي على صفحات مفهرسة بعد. اختر كتاباً مفهرساً أو ارفع ملف PDF مباشرة.',
      });
      return;
    }
    if (textbookSourceMode === 'pdf' && !textbookPdf) {
      setFeedback({
        type: 'error',
        text: 'يرجى رفع ملف PDF للكتاب الدراسي أولاً.',
      });
      return;
    }

    setIsAnalyzing(true);
    try {
      setAnalyzeStatusText('جاري تحليل خارطة الفصول والدروس من الكتاب المنهجي...');
      let preparedBlueprintPdf;
      if (textbookSourceMode === 'pdf' && textbookPdf) {
        // Keep payload well under Vercel's 4MB body limit
        preparedBlueprintPdf = await preparePdfForAiExtraction(textbookPdf, {
          startPage: Math.max(1, blueprintStartPage),
          endPage: Math.max(blueprintStartPage, Math.min(blueprintStartPage + 5, blueprintEndPage)),
          maxPages: 6,
          maxRenderedImages: 3,
          alwaysRenderMathImages: true,
        });
      }

      const chapterPages =
        textbookSourceMode === 'indexed'
          ? indexedPages.filter(
              (p) =>
                !targetChapterId ||
                !p.chapterId ||
                p.chapterId === targetChapterId
            )
          : [];

      const bp = await aiLearningService.generatePipelineBlueprint({
        pdfFile: preparedBlueprintPdf,
        textbookPages:
          textbookSourceMode === 'indexed'
            ? (chapterPages.length > 0 ? chapterPages : indexedPages)
                .slice(0, 60)
                .map((p) => ({
                  pageNumber: p.pageNumber,
                  printedPageNumber: p.printedPageNumber,
                  title: p.title,
                  extractedText: p.extractedText || '',
                }))
            : undefined,
        availableChapters: chapters.map((c) => ({ id: c.id, title: c.title })),
        availableLessons: allLessons.map((l) => ({
          id: l.id,
          chapterId: l.chapterId,
          title: l.title,
        })),
      });

      const flattened: QueueLessonItem[] = [];
      (bp.chapters || []).forEach((ch: PipelineBlueprintChapter, cIdx: number) => {
        const matchedChId = ch.suggestedChapterId || targetChapterId || chapters[0]?.id || '';
        const matchedUnitId =
          unitsByChapter[matchedChId]?.[0]?.id || targetUnitId || '';
        (ch.lessons || []).forEach((l, lIdx) => {
          flattened.push({
            key: `q-${cIdx}-${lIdx}-${Date.now()}`,
            chapterTitle: ch.chapterTitle,
            chapterId: matchedChId,
            unitId: matchedUnitId,
            lessonTitle: l.lessonTitle,
            existingLessonId: l.suggestedLessonId || undefined,
            pageStart: l.pageStart,
            pageEnd: l.pageEnd,
            keyTopics: l.keyTopics || [],
            estimatedMinutes: l.estimatedMinutes || 30,
            difficulty: l.difficulty || 'medium',
            stage: 'queued',
          });
        });
      });

      setBlueprintSummary(bp.textbookSummary || '');

      let mins: ExtractedMinisterialItem[] = [];
      if (ministerialQuestionsPdf || ministerialSolutionsPdf) {
        const start = Math.max(1, ministerialPagesStart);
        const end = Math.max(start, ministerialPagesEnd);
        const batchSize = 2; // Small batches stay well below Vercel 4MB & 60s limits
        let batchIndex = 1;
        const totalBatches = Math.ceil((end - start + 1) / batchSize);

        for (let pg = start; pg <= end; pg += batchSize) {
          const batchEnd = Math.min(end, pg + batchSize - 1);
          setAnalyzeStatusText(
            `جاري استخراج وتصنيف الأسئلة الوزارية والحلول (دفعة ${batchIndex} من ${totalBatches}: صفحات ${pg}-${batchEnd})...`
          );

          const [qPrepared, sPrepared] = await Promise.all([
            ministerialQuestionsPdf
              ? preparePdfForAiExtraction(ministerialQuestionsPdf, {
                  startPage: pg,
                  endPage: batchEnd,
                  maxPages: batchSize,
                  maxRenderedImages: 2,
                  alwaysRenderMathImages: true,
                })
              : Promise.resolve(undefined),
            ministerialSolutionsPdf
              ? preparePdfForAiExtraction(ministerialSolutionsPdf, {
                  startPage: pg,
                  endPage: batchEnd,
                  maxPages: batchSize,
                  maxRenderedImages: 2,
                  alwaysRenderMathImages: true,
                })
              : Promise.resolve(undefined),
          ]);

          const extracted = await aiLearningService.extractMinisterialFromPdfs({
            questionsFile: qPrepared,
            solutionsFile: sPrepared,
            defaultYear: Number(ministerialDefaultYear) || undefined,
            defaultRound: ministerialDefaultRound,
            availableChapters: chapters.map((c) => ({ id: c.id, title: c.title })),
            availableLessons: allLessons.map((l) => ({
              id: l.id,
              chapterId: l.chapterId,
              title: l.title,
            })),
          });

          const normalizedBatch: ExtractedMinisterialItem[] = (
            extracted.questions || []
          ).map((q, idx) => ({
            id: `min-${pg}-${idx}-${Date.now()}`,
            year: q.year,
            round: q.round,
            marks: q.marks,
            questionText: q.questionText,
            questionType: q.questionType,
            options: q.options || [],
            correctAnswer: q.correctAnswer,
            solution: q.solution,
            topic: q.topic,
            suggestedChapterId: q.suggestedChapterId,
            suggestedLessonId: q.suggestedLessonId,
            suggestedLessonTitle: q.suggestedLessonTitle,
            difficulty: q.difficulty,
          }));

          mins = [...mins, ...normalizedBatch];
          batchIndex++;
        }
      }

      const assignedMins = assignMinisterialsToQueue(mins, flattened);
      setQueueItems(flattened);
      setExtractedMinisterials(assignedMins);
      setStep(2);
      setFeedback({
        type: 'success',
        text: `تم تحليل الخارطة بنجاح: ${flattened.length} دروس جاهزة للطابور${assignedMins.length > 0 ? ` + ربط ${assignedMins.length} سؤال وزاري حقيقي.` : '.'}`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'تعذر تحليل ملفات الكتاب أو الوزاريات. جرّب نطاق صفحات أصغر.',
      });
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStatusText('');
    }
  };

  const updateQueueItemStage = (
    key: string,
    updates: Partial<QueueLessonItem>
  ) => {
    setQueueItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...updates } : item))
    );
  };

  const processSingleQueueItem = async (item: QueueLessonItem) => {
    const chId = item.chapterId || targetChapterId;
    const uId = item.unitId || targetUnitId;
    if (!chId || !uId) {
      updateQueueItemStage(item.key, {
        stage: 'failed',
        error: 'يرجى تحديد الفصل والوحدة لهذا الدرس قبل التشغيل.',
      });
      return;
    }

    const chapterObj = chapters.find((c) => c.id === chId);
    const unitObj = (unitsByChapter[chId] || []).find((u) => u.id === uId);
    const matchedMins = extractedMinisterials.filter(
      (m) => m.assignedQueueKey === item.key
    );

    try {
      updateQueueItemStage(item.key, { stage: 'extracting', error: undefined });

      let preparedPdf;
      let lessonIndexedPages: Array<{
        pageNumber: number;
        printedPageNumber?: number;
        title?: string;
        extractedText: string;
      }> | undefined;

      if (textbookSourceMode === 'pdf' && textbookPdf) {
        preparedPdf = await preparePdfForAiExtraction(textbookPdf, {
          startPage: Math.max(1, item.pageStart),
          endPage: Math.max(item.pageStart, Math.min(item.pageStart + 5, item.pageEnd)),
          maxPages: 6,
          maxRenderedImages: 3,
          alwaysRenderMathImages: true,
        });
      } else {
        const subset = indexedPages.filter((p) => {
          const pNum = Number(p.printedPageNumber || p.pageNumber || 1);
          return pNum >= item.pageStart && pNum <= item.pageEnd && Boolean(p.extractedText?.trim());
        });
        lessonIndexedPages = (subset.length > 0 ? subset : indexedPages.slice(0, 6))
          .slice(0, 12)
          .map((p) => ({
            pageNumber: p.pageNumber,
            printedPageNumber: p.printedPageNumber,
            title: p.title,
            extractedText: p.extractedText || '',
          }));
      }

      updateQueueItemStage(item.key, { stage: 'writing' });

      const pkg = await aiLearningService.generateLessonPackageFromPdf({
        lessonTitle: item.lessonTitle,
        chapterTitle: chapterObj?.title || item.chapterTitle,
        unitTitle: unitObj?.title,
        pdfFile: preparedPdf,
        textbookPages: lessonIndexedPages,
        matchedMinisterials: matchedMins.map((m) => ({
          year: m.year,
          round: m.round,
          questionText: m.questionText,
          solution: m.solution,
        })),
        generatePracticeQuestionsCount: practicePerLesson,
        generateFlashcards,
      });

      updateQueueItemStage(item.key, { stage: 'linking' });

      const lessonPayload = {
        title: pkg.suggestedLessonTitle || item.lessonTitle,
        slug: (pkg.suggestedLessonTitle || item.lessonTitle)
          .toLowerCase()
          .replace(/\s+/g, '-'),
        chapterId: chId,
        unitId: uId,
        description:
          pkg.lessonDescription ||
          pkg.structuredContent?.coreConcept?.slice(0, 180) ||
          item.lessonTitle,
        content: pkg.structuredContent?.detailedExplanation || '',
        textbookExcerpt: pkg.textbookExcerpt || '',
        textbookPageStart: pkg.printedPageStart || item.pageStart,
        textbookPageEnd: pkg.printedPageEnd || item.pageEnd,
        learningObjectives:
          pkg.structuredContent?.beforeYouStart?.whatYouWillLearn || [],
        structuredContent: pkg.structuredContent,
        duration: item.estimatedMinutes || 30,
        status: 'draft' as const,
      };

      let savedLessonId = '';
      if (item.existingLessonId) {
        await curriculumService.updateLesson(item.existingLessonId, lessonPayload);
        savedLessonId = item.existingLessonId;
      } else {
        const ref = await curriculumService.addLesson({
          ...lessonPayload,
          order: allLessons.length + 1,
        });
        savedLessonId = ref.id;
      }

      // Save AI-generated practice questions explicitly marked as NOT ministerial
      let savedPractice = 0;
      for (const q of pkg.practiceQuestions || []) {
        await questionBankService.addQuestion({
          chapterId: chId,
          unitId: uId,
          lessonId: savedLessonId,
          topic: q.topic || item.lessonTitle,
          questionType: (['multiple_choice', 'numerical', 'essay'].includes(
            q.questionType
          )
            ? q.questionType
            : 'multiple_choice') as any,
          difficulty: (['easy', 'medium', 'hard', 'very_hard'].includes(
            q.difficulty
          )
            ? q.difficulty
            : 'medium') as any,
          questionText: q.questionText,
          options: q.options || [],
          correctAnswer: q.correctAnswer,
          solution: q.solution,
          explanation: q.explanation || q.mistakeTrap || '',
          hints: q.hints || [],
          tags: [item.lessonTitle, 'تدريبي بمستوى وزاري', 'المصنع الذكي'],
          source: 'تدريبي بمستوى وزاري — توليد ذكي',
          isMinisterial: false,
          status: 'draft',
        });
        savedPractice++;
      }

      // Save real extracted ministerial questions linked to this lesson
      let savedMins = 0;
      for (const m of matchedMins) {
        await questionBankService.addQuestion({
          chapterId: chId,
          unitId: uId,
          lessonId: savedLessonId,
          topic: m.topic || item.lessonTitle,
          questionType: m.questionType,
          difficulty: m.difficulty,
          questionText: m.questionText,
          options: m.options || [],
          correctAnswer: m.correctAnswer,
          solution: m.solution,
          defaultMarks: m.marks || 10,
          tags: [item.lessonTitle, 'وزاري', String(m.year)],
          source: 'ملف الأسئلة الوزارية المرفوع',
          sourceYear: m.year,
          sourceRound: m.round,
          isMinisterial: true,
          status: 'draft',
        });
        savedMins++;
      }

      // Save generated flashcards if enabled
      let savedCards = 0;
      if (generateFlashcards && Array.isArray(pkg.generatedFlashcards)) {
        for (const fc of pkg.generatedFlashcards) {
          const category = (VALID_FLASHCARD_CATEGORIES.has(fc.category)
            ? fc.category
            : 'must_remember_idea') as FlashcardCategory;
          await flashcardService.createFlashcard({
            title: fc.title,
            originalImageUrl: '',
            chapterId: chId,
            unitId: uId,
            lessonId: savedLessonId,
            topic: item.lessonTitle,
            category,
            priority: fc.priority || 'high',
            status: 'draft',
            aiExplanation: {
              simplifiedTitle: fc.title,
              shortExplanation: fc.shortExplanation,
              whyIsItWrong: fc.whyIsItWrong,
              howToAvoid: fc.howToAvoid,
              whatToRemember: fc.whatToRemember,
              formulaOrLatex: fc.formulaOrLatex,
            },
            tags: [item.lessonTitle, 'بطاقة ذكية'],
          });
          savedCards++;
        }
      }

      updateQueueItemStage(item.key, {
        stage: 'ready',
        savedLessonId,
        savedStatus: 'draft',
        savedQuestionsCount: savedPractice,
        savedMinisterialsCount: savedMins,
        savedFlashcardsCount: savedCards,
      });
    } catch (err: any) {
      updateQueueItemStage(item.key, {
        stage: 'failed',
        error: err?.message || 'حدث خطأ أثناء بناء الدرس. اضغط إعادة المحاولة.',
      });
    }
  };

  const handleRunQueue = async (singleKey?: string) => {
    setFeedback(null);
    setStep(3);
    pauseRequestedRef.current = false;
    setIsQueueRunning(true);

    try {
      const targets = singleKey
        ? queueItems.filter((q) => q.key === singleKey)
        : queueItems.filter((q) => q.stage === 'queued' || q.stage === 'failed');

      for (const item of targets) {
        if (pauseRequestedRef.current) {
          setFeedback({
            type: 'success',
            text: 'تم إيقاف الطابور مؤقتاً. يمكنك استئناف التنفيذ من نفس النقطة.',
          });
          break;
        }
        await processSingleQueueItem(item);
      }
      if (!pauseRequestedRef.current && !singleKey) {
        setStep(4);
      }
    } finally {
      setIsQueueRunning(false);
    }
  };

  const handlePublishAllReady = async () => {
    const readyItems = queueItems.filter(
      (q) => q.stage === 'ready' && q.savedLessonId && q.savedStatus !== 'published'
    );
    if (readyItems.length === 0) return;

    setIsPublishingAll(true);
    setFeedback(null);
    try {
      let publishedCount = 0;
      for (const item of readyItems) {
        if (!item.savedLessonId) continue;
        await curriculumService.updateLesson(item.savedLessonId, {
          status: 'published',
        });
        updateQueueItemStage(item.key, { savedStatus: 'published' });
        publishedCount++;
      }
      setFeedback({
        type: 'success',
        text: `تم نشر ${publishedCount} درساً جاهزاً للطلاب بنجاح.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'تعذر نشر بعض الدروس. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setIsPublishingAll(false);
    }
  };

  const readyCount = queueItems.filter((q) => q.stage === 'ready').length;
  const failedCount = queueItems.filter((q) => q.stage === 'failed').length;
  const queuedCount = queueItems.filter((q) => q.stage === 'queued').length;
  const publishedCount = queueItems.filter((q) => q.savedStatus === 'published').length;
  const progressPercent =
    queueItems.length > 0 ? Math.round((readyCount / queueItems.length) * 100) : 0;

  if (isLoadingMeta) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-gradient-to-l from-slate-900 via-primary-950 to-slate-900 text-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 border border-white/15 px-2.5 py-1 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>المصنع الذكي المستقل للمنهج والوزاريات</span>
            </div>
            <h2 className="text-lg sm:text-2xl font-black font-cairo">
              ارفع الكتاب + الوزاريات مرة واحدة واترك الذكاء الاصطناعي يبني ويربط كل درس
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 max-w-3xl leading-relaxed">
              يعمل بطابور آمن متوافق مع حدود Vercel (درس واحد/دفعة صغيرة لكل طلب) مع حفظ التقدم، الإيقاف المؤقت، إعادة المحاولة لأي درس، ومعاينة الطالب قبل النشر.
            </p>
          </div>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1">
          {[
            { id: 1 as const, label: '1. رفع المصادر مرة واحدة' },
            { id: 2 as const, label: '2. الخارطة وربط الوزاريات' },
            { id: 3 as const, label: '3. التشغيل التلقائي (طابور)' },
            { id: 4 as const, label: '4. المعاينة ونشر الكل' },
          ].map((st) => {
            const active = step === st.id;
            const done = step > st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  if (st.id === 1 || queueItems.length > 0) setStep(st.id);
                }}
                className={cn(
                  'rounded-xl border px-3 py-2 text-xs font-bold text-right transition-colors cursor-pointer',
                  active
                    ? 'bg-white text-slate-900 border-white'
                    : done
                      ? 'bg-emerald-500/20 text-emerald-100 border-emerald-400/35'
                      : 'bg-white/5 text-slate-300 border-white/15 hover:bg-white/10'
                )}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            'p-4 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* STEP 1: Upload Once */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Textbook Source Card */}
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-primary-600" />
                  مصدر الكتاب المنهجي
                </h3>
                <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setTextbookSourceMode('indexed')}
                    className={cn(
                      'px-2.5 py-1 rounded-md cursor-pointer',
                      textbookSourceMode === 'indexed'
                        ? 'bg-white shadow-xs text-primary-700'
                        : 'text-slate-600'
                    )}
                  >
                    كتاب مفهرس
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextbookSourceMode('pdf')}
                    className={cn(
                      'px-2.5 py-1 rounded-md cursor-pointer',
                      textbookSourceMode === 'pdf'
                        ? 'bg-white shadow-xs text-primary-700'
                        : 'text-slate-600'
                    )}
                  >
                    رفع PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الفصل المستهدف (افتراضي)
                  </label>
                  <select
                    value={targetChapterId}
                    onChange={(e) => setTargetChapterId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الوحدة المستهدفة (افتراضي)
                  </label>
                  <select
                    value={targetUnitId}
                    onChange={(e) => setTargetUnitId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    {availableUnitsForTarget.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {textbookSourceMode === 'indexed' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    اختر الكتاب المفهرس
                  </label>
                  <select
                    value={selectedTextbookId}
                    onChange={(e) => setSelectedTextbookId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    {textbooks.map((tb) => (
                      <option key={tb.id} value={tb.id}>
                        {tb.title}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    الصفحات المفهرسة المتوفرة: {indexedPages.length} صفحة
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <input
                    ref={textbookInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => setTextbookPdf(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    onClick={() => textbookInputRef.current?.click()}
                    className="w-full rounded-xl border-2 border-dashed border-slate-300 hover:border-primary-400 bg-slate-50 p-4 text-center space-y-1.5 cursor-pointer transition-colors"
                  >
                    <Upload className="w-5 h-5 mx-auto text-primary-600" />
                    <div className="text-xs font-bold text-slate-800">
                      {textbookPdf ? textbookPdf.name : 'اختر ملف PDF للكتاب أو الفصل'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      تُقسَّم الصفحات تلقائياً على دفعات صغيرة آمنة لـ Vercel
                    </div>
                  </button>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        من صفحة (تحليل الخارطة)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={blueprintStartPage}
                        onChange={(e) => setBlueprintStartPage(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        إلى صفحة (حتى 6 صفحات)
                      </label>
                      <input
                        type="number"
                        min={blueprintStartPage}
                        value={blueprintEndPage}
                        onChange={(e) => setBlueprintEndPage(Math.max(blueprintStartPage, Number(e.target.value) || blueprintStartPage))}
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    تمارين تدريبية لكل درس
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={6}
                    value={practicePerLesson}
                    onChange={(e) => setPracticePerLesson(Math.min(6, Math.max(2, Number(e.target.value) || 4)))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={generateFlashcards}
                    onChange={(e) => setGenerateFlashcards(e.target.checked)}
                    className="rounded text-primary-600"
                  />
                  <span>توليد بطاقات مراجعة ذكية</span>
                </label>
              </div>
            </CardContent>
          </Card>

          {/* Ministerial PDFs Card */}
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Award className="w-4 h-4 text-amber-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  الأسئلة الوزارية والحلول النموذجية (اختياري)
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <input
                    ref={minQInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => setMinisterialQuestionsPdf(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    onClick={() => minQInputRef.current?.click()}
                    className="w-full rounded-xl border-2 border-dashed border-amber-200 hover:border-amber-400 bg-amber-50/40 p-3.5 text-center space-y-1 cursor-pointer"
                  >
                    <FileText className="w-4.5 h-4.5 mx-auto text-amber-600" />
                    <div className="text-xs font-bold text-slate-800 truncate">
                      {ministerialQuestionsPdf ? ministerialQuestionsPdf.name : 'ملف الأسئلة الوزارية PDF'}
                    </div>
                  </button>
                </div>

                <div>
                  <input
                    ref={minSInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => setMinisterialSolutionsPdf(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    onClick={() => minSInputRef.current?.click()}
                    className="w-full rounded-xl border-2 border-dashed border-emerald-200 hover:border-emerald-400 bg-emerald-50/40 p-3.5 text-center space-y-1 cursor-pointer"
                  >
                    <FileText className="w-4.5 h-4.5 mx-auto text-emerald-600" />
                    <div className="text-xs font-bold text-slate-800 truncate">
                      {ministerialSolutionsPdf ? ministerialSolutionsPdf.name : 'ملف الحلول النموذجية PDF'}
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">من صفحة</label>
                  <input
                    type="number"
                    min={1}
                    value={ministerialPagesStart}
                    onChange={(e) => setMinisterialPagesStart(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">إلى صفحة</label>
                  <input
                    type="number"
                    min={ministerialPagesStart}
                    value={ministerialPagesEnd}
                    onChange={(e) => setMinisterialPagesEnd(Math.max(ministerialPagesStart, Number(e.target.value) || ministerialPagesStart))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">السنة (اختياري)</label>
                  <input
                    type="number"
                    placeholder="تلقائي"
                    value={ministerialDefaultYear}
                    onChange={(e) => setMinisterialDefaultYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الدور</label>
                  <select
                    value={ministerialDefaultRound}
                    onChange={(e) => setMinisterialDefaultRound(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="first">الأول</option>
                    <option value="second">الثاني</option>
                    <option value="third">الثالث</option>
                    <option value="preliminary">التمهيدي</option>
                    <option value="supplementary">التكميلي</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 leading-relaxed">
                عند إرفاق الأسئلة والحلول، يتم استخلاصها بدفعات صغيرة (صفحتين لكل طلب) وتصنيفها تلقائياً إلى كل درس مع السنة والدور الحقيقيين فقط دون أي اختلاق.
              </div>

              <Button
                onClick={() => void handleAnalyzeAndBlueprint()}
                disabled={isAnalyzing}
                className="w-full min-h-[44px] gap-2 font-bold"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{analyzeStatusText || 'جاري التحليل...'}</span>
                  </>
                ) : (
                  <>
                    <Layers className="w-4 h-4" />
                    <span>تحليل الخارطة وتصنيف الوزاريات</span>
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 2: Review Editable Blueprint & Matched Ministerials */}
      {step === 2 && (
        <div className="space-y-4">
          <Card className="border-slate-200">
            <CardContent className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                    خارطة الدروس المستخرجة ({queueItems.length})
                  </h3>
                  {blueprintSummary && (
                    <p className="text-xs text-slate-500 mt-0.5">{blueprintSummary}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setStep(1)}
                    className="text-xs gap-1"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span>تعديل المصادر</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setQueueItems((prev) => [
                        ...prev,
                        {
                          key: `manual-${Date.now()}`,
                          chapterTitle: chapters.find((c) => c.id === targetChapterId)?.title || '',
                          chapterId: targetChapterId,
                          unitId: targetUnitId,
                          lessonTitle: 'درس جديد',
                          pageStart: 1,
                          pageEnd: 4,
                          keyTopics: [],
                          estimatedMinutes: 30,
                          difficulty: 'medium',
                          stage: 'queued',
                        },
                      ])
                    }
                    className="text-xs gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة درس</span>
                  </Button>
                  <Button
                    onClick={() => void handleRunQueue()}
                    disabled={queueItems.length === 0 || isQueueRunning}
                    className="text-xs gap-1.5 font-bold"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>بدء التشغيل التلقائي ({queueItems.length})</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {queueItems.map((item, idx) => {
                  const linkedCount = extractedMinisterials.filter(
                    (m) => m.assignedQueueKey === item.key
                  ).length;
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                    >
                      <div className="md:col-span-5 flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white border border-slate-200 text-xs font-extrabold tabular-nums">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={item.lessonTitle}
                          onChange={(e) =>
                            updateQueueItemStage(item.key, { lessonTitle: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                        />
                      </div>

                      <div className="md:col-span-2 flex items-center gap-1.5 text-xs">
                        <input
                          type="number"
                          min={1}
                          value={item.pageStart}
                          onChange={(e) =>
                            updateQueueItemStage(item.key, {
                              pageStart: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center tabular-nums"
                        />
                        <span className="text-slate-400">–</span>
                        <input
                          type="number"
                          min={item.pageStart}
                          value={item.pageEnd}
                          onChange={(e) =>
                            updateQueueItemStage(item.key, {
                              pageEnd: Math.max(item.pageStart, Number(e.target.value) || item.pageStart),
                            })
                          }
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center tabular-nums"
                        />
                      </div>

                      <div className="md:col-span-3">
                        <select
                          value={item.chapterId}
                          onChange={(e) => {
                            const newCh = e.target.value;
                            const firstU = unitsByChapter[newCh]?.[0]?.id || '';
                            updateQueueItemStage(item.key, { chapterId: newCh, unitId: firstU });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px]"
                        >
                          {chapters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md tabular-nums">
                          <Award className="w-3 h-3" />
                          {linkedCount}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setQueueItems((prev) => prev.filter((q) => q.key !== item.key))
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label="حذف الدرس من الطابور"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {extractedMinisterials.length > 0 && (
            <Card className="border-amber-200">
              <CardContent className="p-5 space-y-3">
                <h4 className="font-bold text-sm text-amber-950 flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-600" />
                  الأسئلة الوزارية المستخرجة والمطابقة ({extractedMinisterials.length})
                </h4>
                <div className="max-h-72 overflow-y-auto space-y-2">
                  {extractedMinisterials.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-amber-800 tabular-nums">
                          {m.year} · {m.round} · {m.marks} درجات
                        </div>
                        <p className="text-slate-700 truncate">{m.questionText}</p>
                      </div>
                      <select
                        value={m.assignedQueueKey || ''}
                        onChange={(e) =>
                          setExtractedMinisterials((prev) =>
                            prev.map((it) =>
                              it.id === m.id ? { ...it, assignedQueueKey: e.target.value } : it
                            )
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] shrink-0"
                      >
                        {queueItems.map((q) => (
                          <option key={q.key} value={q.key}>
                            {q.lessonTitle}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* STEP 3 & 4: Live Queue Execution + One-Click Publish */}
      {(step === 3 || step === 4) && (
        <Card className="border-slate-200">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="space-y-1">
                <h3 className="font-bold text-slate-900 text-base">
                  {step === 4 ? 'المراجعة النهائية والنشر' : 'حالة الطابور التلقائي الحية'}
                </h3>
                <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                  <span className="text-emerald-700">جاهز: {readyCount}</span>
                  <span className="text-slate-500">في الانتظار: {queuedCount}</span>
                  {failedCount > 0 && <span className="text-rose-700">فشل: {failedCount}</span>}
                  {publishedCount > 0 && (
                    <span className="text-primary-700">منشور: {publishedCount}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {isQueueRunning ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      pauseRequestedRef.current = true;
                    }}
                    className="text-xs gap-1.5 border-amber-300 text-amber-800"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>إيقاف مؤقت</span>
                  </Button>
                ) : (
                  (queuedCount > 0 || failedCount > 0) && (
                    <Button
                      size="sm"
                      onClick={() => void handleRunQueue()}
                      className="text-xs gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>استئناف الطابور</span>
                    </Button>
                  )
                )}

                {readyCount > publishedCount && (
                  <Button
                    size="sm"
                    onClick={() => void handlePublishAllReady()}
                    disabled={isPublishingAll}
                    className="text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    {isPublishingAll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Rocket className="w-3.5 h-3.5" />
                    )}
                    <span>نشر الكل ({readyCount - publishedCount})</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Overall Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600 tabular-nums">
                <span>التقدم الكلي</span>
                <span>{progressPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Live Items */}
            <div className="space-y-2.5">
              {queueItems.map((item, idx) => {
                const st = STAGE_META[item.stage];
                const isBusy =
                  item.stage === 'extracting' ||
                  item.stage === 'writing' ||
                  item.stage === 'linking';
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white border border-slate-200 text-xs font-extrabold tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-sm text-slate-900 truncate">
                          {item.lessonTitle}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold',
                            st.badgeClass
                          )}
                        >
                          {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                          {item.stage === 'ready' && <CheckCircle2 className="w-3 h-3" />}
                          {item.stage === 'failed' && <AlertTriangle className="w-3 h-3" />}
                          {item.stage === 'queued' && <Clock className="w-3 h-3" />}
                          <span>{st.label}</span>
                        </span>
                        {item.savedStatus === 'published' && (
                          <span className="rounded-md bg-primary-600 text-white px-2 py-0.5 text-[10px] font-bold">
                            منشور
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 tabular-nums">
                        صفحات {item.pageStart}–{item.pageEnd}
                        {item.stage === 'ready' && (
                          <>
                            {' · '}تمارين تدريبية: {item.savedQuestionsCount || 0}
                            {' · '}وزاريات: {item.savedMinisterialsCount || 0}
                            {' · '}بطاقات: {item.savedFlashcardsCount || 0}
                          </>
                        )}
                      </div>

                      {item.error && (
                        <p className="text-xs font-bold text-rose-700">{item.error}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.stage === 'failed' && !isQueueRunning && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleRunQueue(item.key)}
                          className="text-xs gap-1 border-rose-200 text-rose-700"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>إعادة المحاولة</span>
                        </Button>
                      )}
                      {item.savedLessonId && (
                        <Link
                          to={`/student/lesson/${item.savedLessonId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-primary-200 bg-primary-50 px-3 py-1.5 text-xs font-bold text-primary-700 hover:bg-primary-100"
                        >
                          <span>معاينة كطالب</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
