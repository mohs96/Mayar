import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  Edit3,
  Eye,
  FileText,
  Layers,
  Loader2,
  PlayCircle,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import { MathMarkdown } from '../ui/MathMarkdown';
import { UploadProgressCard } from '../ui/UploadProgressCard';
import { AiCurriculumStructurerModal } from './AiCurriculumStructurerModal';
import { curriculumStructurerService } from '../../services/curriculumStructurerService';
import { educationalFilesService } from '../../services/educationalFilesService';
import { formatFileSizeAr } from '../../services/chunkedUploadService';
import {
  EDUCATIONAL_FILE_TAGS,
  IRAQI_MATH_CHAPTERS,
  type EducationalFileTag,
  type FormulaFlashcard,
  type SolvedExampleCard,
  type SolvedExampleStep,
  type StructuredCurriculumTopic,
  type VideoTimestampItem,
} from '../../lib/curriculum/iraqiMathChapters';
import type {
  EducationalFileRecord,
  EducationalFileUploadProgress,
  EducationalSourceType,
} from '../../types/educationalFiles';

type ContentTab = 'files' | 'examples' | 'flashcards' | 'video';

interface CurriculumStructurerWorkspaceProps {
  files: EducationalFileRecord[];
  onRefreshFiles: () => Promise<void> | void;
  onPreviewFile: (file: EducationalFileRecord) => void;
  onDownloadFile: (file: EducationalFileRecord) => void;
  onDeleteFile: (fileId: string) => Promise<void>;
  activeStorageProvider?: 'cloudflare_r2' | 'supabase' | 'none';
}

const TAG_TO_SOURCE_TYPE: Record<EducationalFileTag, EducationalSourceType> = {
  'ملزمة شرح': 'teacher_notes',
  'أسئلة وزارية': 'ministerial',
  'ملخص قوانين': 'worksheet',
  'إثرائي': 'reference',
};

function makeLocalId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CurriculumStructurerWorkspace({
  files,
  onRefreshFiles,
  onPreviewFile,
  onDownloadFile,
  onDeleteFile,
  activeStorageProvider,
}: CurriculumStructurerWorkspaceProps) {
  const [topics, setTopics] = useState<StructuredCurriculumTopic[]>([]);
  const [isLoadingTopics, setIsLoadingTopics] = useState(true);
  const [selectedChapterId, setSelectedChapterId] = useState<string>(IRAQI_MATH_CHAPTERS[0].id);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ContentTab>('files');

  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);

  const [isAddingTopic, setIsAddingTopic] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicSummary, setNewTopicSummary] = useState('');
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editTopicTitle, setEditTopicTitle] = useState('');
  const [editTopicSummary, setEditTopicSummary] = useState('');
  const [confirmDeleteTopicId, setConfirmDeleteTopicId] = useState<string | null>(null);
  const [isBusyTopic, setIsBusyTopic] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedTag, setSelectedTag] = useState<EducationalFileTag>('ملزمة شرح');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<EducationalFileUploadProgress | null>(null);
  const [confirmDeleteFileId, setConfirmDeleteFileId] = useState<string | null>(null);

  const [isAddingExample, setIsAddingExample] = useState(false);
  const [editingExampleId, setEditingExampleId] = useState<string | null>(null);
  const [exQuestion, setExQuestion] = useState('');
  const [exYear, setExYear] = useState('');
  const [exMistake, setExMistake] = useState('');
  const [exSteps, setExSteps] = useState<SolvedExampleStep[]>([
    { id: makeLocalId('s'), title: 'الخطوة الأولى', mathLatex: '', whyExplanation: '' },
  ]);

  const [isAddingCard, setIsAddingCard] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [fcFront, setFcFront] = useState('');
  const [fcBack, setFcBack] = useState('');
  const [fcExample, setFcExample] = useState('');
  const [flippedCardIds, setFlippedCardIds] = useState<Set<string>>(new Set());

  const [videoUrl, setVideoUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoTimestamps, setVideoTimestamps] = useState<VideoTimestampItem[]>([]);
  const [isSavingVideo, setIsSavingVideo] = useState(false);

  const selectedChapter = useMemo(
    () => IRAQI_MATH_CHAPTERS.find((c) => c.id === selectedChapterId) || IRAQI_MATH_CHAPTERS[0],
    [selectedChapterId]
  );

  const chapterTopics = useMemo(
    () =>
      topics
        .filter((t) => t.chapterId === selectedChapterId)
        .sort((a, b) => a.order - b.order),
    [topics, selectedChapterId]
  );

  const selectedTopic = useMemo(
    () => chapterTopics.find((t) => t.id === selectedTopicId) || chapterTopics[0] || null,
    [chapterTopics, selectedTopicId]
  );

  const topicFiles = useMemo(() => {
    if (!selectedTopic) return [];
    const targetTitle = selectedTopic.title.trim().toLowerCase();
    return files.filter((f) => {
      const sameChapter = f.chapter_id === selectedChapter.id || f.chapter_name === selectedChapter.title;
      const sameTopic =
        (f.topic || '').trim().toLowerCase() === targetTitle ||
        (f.lesson_id && f.lesson_id === selectedTopic.id);
      return sameChapter && sameTopic;
    });
  }, [files, selectedChapter, selectedTopic]);

  const chapterFileCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ch of IRAQI_MATH_CHAPTERS) {
      counts[ch.id] = files.filter(
        (f) => f.chapter_id === ch.id || f.chapter_name === ch.title
      ).length;
    }
    return counts;
  }, [files]);

  const loadTopics = async () => {
    setIsLoadingTopics(true);
    try {
      const res = await curriculumStructurerService.listTopics();
      setTopics(res.topics);
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر تحميل مواضيع المنهج.');
    } finally {
      setIsLoadingTopics(false);
    }
  };

  useEffect(() => {
    void loadTopics();
  }, []);

  useEffect(() => {
    if (chapterTopics.length > 0 && !chapterTopics.some((t) => t.id === selectedTopicId)) {
      setSelectedTopicId(chapterTopics[0].id);
    } else if (chapterTopics.length === 0) {
      setSelectedTopicId(null);
    }
  }, [chapterTopics, selectedTopicId]);

  useEffect(() => {
    if (!selectedTopic?.videoWalkthrough) {
      setVideoUrl('');
      setVideoTitle('');
      setVideoTimestamps([]);
      return;
    }
    setVideoUrl(selectedTopic.videoWalkthrough.url || '');
    setVideoTitle(selectedTopic.videoWalkthrough.title || '');
    setVideoTimestamps(selectedTopic.videoWalkthrough.timestamps || []);
  }, [selectedTopic?.id, selectedTopic?.videoWalkthrough]);

  const notify = (msg: string) => {
    setBannerError(null);
    setBannerSuccess(msg);
  };

  const handleCreateTopic = async () => {
    if (!newTopicTitle.trim()) {
      setBannerError('يرجى إدخال عنوان الموضوع أو الدرس.');
      return;
    }
    setIsBusyTopic(true);
    setBannerError(null);
    try {
      const created = await curriculumStructurerService.createTopic({
        chapterId: selectedChapter.id,
        title: newTopicTitle.trim(),
        summary: newTopicSummary.trim(),
      });
      setTopics((prev) => [...prev, created]);
      setSelectedTopicId(created.id);
      setNewTopicTitle('');
      setNewTopicSummary('');
      setIsAddingTopic(false);
      notify(`تمت إضافة الموضوع «${created.title}» إلى ${selectedChapter.shortTitle}.`);
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر إنشاء الموضوع الجديد.');
    } finally {
      setIsBusyTopic(false);
    }
  };

  const handleSaveTopicEdit = async (topicId: string) => {
    if (!editTopicTitle.trim()) return;
    setIsBusyTopic(true);
    try {
      const updated = await curriculumStructurerService.updateTopic(topicId, {
        title: editTopicTitle.trim(),
        summary: editTopicSummary.trim(),
      });
      setTopics((prev) => prev.map((t) => (t.id === topicId ? updated : t)));
      setEditingTopicId(null);
      notify('تم تحديث بيانات الموضوع بنجاح.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر تحديث الموضوع.');
    } finally {
      setIsBusyTopic(false);
    }
  };

  const handleMoveTopic = async (topicId: string, direction: 'up' | 'down') => {
    const idx = chapterTopics.findIndex((t) => t.id === topicId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= chapterTopics.length) return;

    const reordered = [...chapterTopics];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);

    const updatedOrders = reordered.map((item, i) => ({ ...item, order: i }));
    setTopics((prev) => {
      const others = prev.filter((t) => t.chapterId !== selectedChapterId);
      return [...others, ...updatedOrders];
    });

    try {
      await curriculumStructurerService.reorderTopics(updatedOrders.map((t) => t.id));
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حفظ ترتيب المواضيع.');
      void loadTopics();
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    setIsBusyTopic(true);
    try {
      await curriculumStructurerService.deleteTopic(topicId);
      setTopics((prev) => prev.filter((t) => t.id !== topicId));
      setConfirmDeleteTopicId(null);
      notify('تم حذف الموضوع بنجاح.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حذف الموضوع.');
    } finally {
      setIsBusyTopic(false);
    }
  };

  const handleUploadLinkedFile = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !selectedTopic) return;
    const file = fileList[0];
    setBannerError(null);
    setBannerSuccess(null);

    try {
      await educationalFilesService.uploadFile(
        file,
        {
          title: file.name.replace(/\.[^.]+$/, ''),
          subjectName: 'الرياضيات (السادس العلمي)',
          chapterId: selectedChapter.id,
          chapterName: selectedChapter.title,
          lessonId: selectedTopic.id,
          lectureName: selectedTopic.title,
          topic: selectedTopic.title,
          sourceType: TAG_TO_SOURCE_TYPE[selectedTag],
          sourceName: selectedTag,
          visibility: 'published',
        },
        {
          onProgress: (prog) => setUploadProgress(prog),
        }
      );
      await onRefreshFiles();
      notify(`تم رفع «${file.name}» وربطه بـ ${selectedTopic.title} (${selectedTag}).`);
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر رفع الملف المحدد.');
    } finally {
      setTimeout(() => setUploadProgress(null), 1800);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resetExampleForm = () => {
    setIsAddingExample(false);
    setEditingExampleId(null);
    setExQuestion('');
    setExYear('');
    setExMistake('');
    setExSteps([
      { id: makeLocalId('s'), title: 'الخطوة الأولى', mathLatex: '', whyExplanation: '' },
    ]);
  };

  const openEditExample = (card: SolvedExampleCard) => {
    setIsAddingExample(true);
    setEditingExampleId(card.id);
    setExQuestion(card.question);
    setExYear(card.ministerialYear || '');
    setExMistake(card.commonMistake || '');
    setExSteps(
      card.steps.length > 0
        ? card.steps
        : [{ id: makeLocalId('s'), title: 'الخطوة الأولى', mathLatex: '', whyExplanation: '' }]
    );
  };

  const handleSaveExample = async () => {
    if (!selectedTopic || !exQuestion.trim()) {
      setBannerError('يرجى إدخال نص المسألة الرياضية.');
      return;
    }
    const cleanSteps = exSteps.filter((s) => s.mathLatex.trim() || s.whyExplanation.trim());
    const card: SolvedExampleCard = {
      id: editingExampleId || makeLocalId('ex'),
      question: exQuestion.trim(),
      ...(exYear.trim() ? { ministerialYear: exYear.trim() } : {}),
      steps: cleanSteps,
      ...(exMistake.trim() ? { commonMistake: exMistake.trim() } : {}),
    };

    const nextExamples = editingExampleId
      ? selectedTopic.solvedExamples.map((e) => (e.id === editingExampleId ? card : e))
      : [...selectedTopic.solvedExamples, card];

    try {
      const updated = await curriculumStructurerService.updateTopic(selectedTopic.id, {
        solvedExamples: nextExamples,
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      resetExampleForm();
      notify('تم حفظ المسألة المحلولة خطوة بخطوة.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حفظ المسألة المحلولة.');
    }
  };

  const handleDeleteExample = async (exampleId: string) => {
    if (!selectedTopic) return;
    const nextExamples = selectedTopic.solvedExamples.filter((e) => e.id !== exampleId);
    try {
      const updated = await curriculumStructurerService.updateTopic(selectedTopic.id, {
        solvedExamples: nextExamples,
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      notify('تم حذف المسألة.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حذف المسألة.');
    }
  };

  const resetCardForm = () => {
    setIsAddingCard(false);
    setEditingCardId(null);
    setFcFront('');
    setFcBack('');
    setFcExample('');
  };

  const openEditCard = (card: FormulaFlashcard) => {
    setIsAddingCard(true);
    setEditingCardId(card.id);
    setFcFront(card.front);
    setFcBack(card.backLatex);
    setFcExample(card.example || '');
  };

  const handleSaveCard = async () => {
    if (!selectedTopic || !fcFront.trim() || !fcBack.trim()) {
      setBannerError('يرجى إدخال السؤال (الوجه الأمامي) والقانون بصيغة LaTeX (الوجه الخلفي).');
      return;
    }
    const card: FormulaFlashcard = {
      id: editingCardId || makeLocalId('fc'),
      front: fcFront.trim(),
      backLatex: fcBack.trim(),
      ...(fcExample.trim() ? { example: fcExample.trim() } : {}),
    };
    const nextCards = editingCardId
      ? selectedTopic.flashcards.map((c) => (c.id === editingCardId ? card : c))
      : [...selectedTopic.flashcards, card];

    try {
      const updated = await curriculumStructurerService.updateTopic(selectedTopic.id, {
        flashcards: nextCards,
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      resetCardForm();
      notify('تم حفظ بطاقة القانون.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حفظ بطاقة القانون.');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    if (!selectedTopic) return;
    const nextCards = selectedTopic.flashcards.filter((c) => c.id !== cardId);
    try {
      const updated = await curriculumStructurerService.updateTopic(selectedTopic.id, {
        flashcards: nextCards,
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      notify('تم حذف البطاقة.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حذف البطاقة.');
    }
  };

  const toggleFlipCard = (cardId: string) => {
    setFlippedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  };

  const handleSaveVideo = async () => {
    if (!selectedTopic) return;
    setIsSavingVideo(true);
    setBannerError(null);
    try {
      const trimmedUrl = videoUrl.trim();
      const updated = await curriculumStructurerService.updateTopic(selectedTopic.id, {
        videoWalkthrough: trimmedUrl
          ? {
              url: trimmedUrl,
              title: videoTitle.trim() || undefined,
              timestamps: videoTimestamps.filter((ts) => ts.time.trim() && ts.label.trim()),
            }
          : null,
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      notify(trimmedUrl ? 'تم حفظ رابط الشرح المرئي والطوابع الزمنية.' : 'تم مسح رابط الشرح المرئي.');
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حفظ رابط الفيديو.');
    } finally {
      setIsSavingVideo(false);
    }
  };

  return (
    <div dir="rtl" className="space-y-4 font-cairo">
      {bannerError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}
      {bannerSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
          <button type="button" onClick={() => setBannerSuccess(null)} className="text-xs underline">
            إغلاق
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-3 lg:sticky lg:top-4 rounded-3xl border border-[#8B85C9]/25 bg-white shadow-sm overflow-hidden">
          <div className="p-4 bg-[#4D3C82] text-white space-y-1">
            <div className="text-[11px] font-bold text-[#F0B775]">المستوى الأول</div>
            <h3 className="text-base font-black">فصول السادس العلمي</h3>
            <p className="text-[11px] text-white/75">اختر فصلاً لتنظيم مواضيعه ومحتواه</p>
          </div>
          <nav className="p-2.5 space-y-1.5">
            {IRAQI_MATH_CHAPTERS.map((chapter) => {
              const isSelected = chapter.id === selectedChapterId;
              const topicCount = topics.filter((t) => t.chapterId === chapter.id).length;
              const fileCount = chapterFileCounts[chapter.id] || 0;
              return (
                <button
                  key={chapter.id}
                  type="button"
                  onClick={() => {
                    setSelectedChapterId(chapter.id);
                    setIsAddingTopic(false);
                    setEditingTopicId(null);
                  }}
                  className={cn(
                    'w-full text-right rounded-2xl p-3 transition-all border',
                    isSelected
                      ? 'bg-[#4D3C82]/8 border-[#4D3C82]/35 shadow-sm'
                      : 'bg-transparent border-transparent hover:bg-slate-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0',
                        isSelected
                          ? 'bg-[#4D3C82] text-white'
                          : 'bg-[#8B85C9]/15 text-[#4D3C82]'
                      )}
                    >
                      {chapter.order}
                    </span>
                    <span className="flex-1 text-xs font-black text-slate-900 truncate">
                      {chapter.shortTitle}
                    </span>
                    <ChevronLeft
                      className={cn(
                        'w-4 h-4 shrink-0 transition-transform',
                        isSelected ? 'text-[#4D3C82]' : 'text-slate-300'
                      )}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] font-bold text-slate-500 pr-8">
                    <span>{topicCount} مواضيع</span>
                    <span>{fileCount} ملفات</span>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="lg:col-span-9 space-y-5 min-w-0">
          <div className="rounded-3xl bg-white border border-[#8B85C9]/25 shadow-sm p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#8B85C9]">
                <span>{selectedChapter.title}</span>
                {selectedTopic && (
                  <>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                    <span className="text-[#4D3C82] font-black">{selectedTopic.title}</span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500">{selectedChapter.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsAddingTopic(true)}
                className="gap-1.5 border-[#4D3C82]/30 text-[#4D3C82] hover:bg-[#4D3C82]/5 font-bold"
              >
                <Plus className="w-4 h-4" />
                <span>موضوع جديد</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setIsAiModalOpen(true)}
                className="gap-2 bg-[#4D3C82] hover:bg-[#3d2f6a] text-white font-black shadow-md shadow-[#4D3C82]/20"
              >
                <Sparkles className="w-4 h-4 text-[#F0B775]" />
                <span>تفصيل وتنظيم ذكي</span>
              </Button>
            </div>
          </div>

          <div className="rounded-3xl bg-white border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-700">
                <Layers className="w-4 h-4 text-[#4D3C82]" />
                <span>المستوى الثاني: مواضيع ودروس {selectedChapter.shortTitle}</span>
              </div>
              <span className="text-[11px] font-bold text-slate-400">
                {chapterTopics.length} موضوع
              </span>
            </div>

            {isAddingTopic && (
              <div className="rounded-2xl bg-[#8B85C9]/8 border border-[#8B85C9]/35 p-3.5 space-y-2.5">
                <input
                  type="text"
                  value={newTopicTitle}
                  onChange={(e) => setNewTopicTitle(e.target.value)}
                  placeholder="عنوان الموضوع أو الدرس (مثال: الصيغة القطبية ومبرهنة ديموافر)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                />
                <input
                  type="text"
                  value={newTopicSummary}
                  onChange={(e) => setNewTopicSummary(e.target.value)}
                  placeholder="وصف مختصر (اختياري)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddingTopic(false)}
                    className="text-xs"
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusyTopic}
                    onClick={() => void handleCreateTopic()}
                    className="text-xs bg-[#4D3C82] hover:bg-[#3d2f6a] text-white font-bold gap-1"
                  >
                    {isBusyTopic ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>إضافة الموضوع</span>
                  </Button>
                </div>
              </div>
            )}

            {isLoadingTopics ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#4D3C82]" />
                <span>جاري تحميل مواضيع الفصل...</span>
              </div>
            ) : chapterTopics.length === 0 ? (
              <div className="py-8 px-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 text-center space-y-2">
                <p className="text-sm font-black text-slate-700">لا توجد مواضيع مضافة في هذا الفصل بعد</p>
                <p className="text-xs text-slate-500">
                  أضف موضوعاً يدوياً أو استخدم زر «تفصيل وتنظيم ذكي» لتفكيك نص أو صفحة ملزمة تلقائياً.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {chapterTopics.map((topic, idx) => {
                  const isActive = selectedTopic?.id === topic.id;
                  const isEditing = editingTopicId === topic.id;
                  const isConfirmDelete = confirmDeleteTopicId === topic.id;
                  return (
                    <div
                      key={topic.id}
                      onClick={() => !isEditing && setSelectedTopicId(topic.id)}
                      className={cn(
                        'rounded-2xl p-3 border transition-all cursor-pointer',
                        isActive
                          ? 'bg-[#4D3C82]/6 border-[#4D3C82]/40'
                          : 'bg-white border-slate-200/80 hover:border-[#8B85C9]/50'
                      )}
                    >
                      {isEditing ? (
                        <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={editTopicTitle}
                            onChange={(e) => setEditTopicTitle(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                          />
                          <input
                            type="text"
                            value={editTopicSummary}
                            onChange={(e) => setEditTopicSummary(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                          <div className="flex justify-end gap-1.5">
                            <Button type="button" variant="outline" size="sm" onClick={() => setEditingTopicId(null)}>
                              إلغاء
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="bg-[#4D3C82] text-white"
                              onClick={() => void handleSaveTopicEdit(topic.id)}
                            >
                              حفظ
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-black text-[#4D3C82] bg-[#8B85C9]/15 px-2 py-0.5 rounded-md">
                                {idx + 1}
                              </span>
                              <span className="text-xs sm:text-sm font-black text-slate-900 truncate">
                                {topic.title}
                              </span>
                            </div>
                            {topic.summary && (
                              <p className="text-[11px] text-slate-500 mt-1 pr-7 line-clamp-1">
                                {topic.summary}
                              </p>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveTopic(topic.id, 'up')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                              title="تحريك للأعلى"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === chapterTopics.length - 1}
                              onClick={() => void handleMoveTopic(topic.id, 'down')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                              title="تحريك للأسفل"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTopicId(topic.id);
                                setEditTopicTitle(topic.title);
                                setEditTopicSummary(topic.summary || '');
                              }}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-[#4D3C82]"
                              title="تعديل الموضوع"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {isConfirmDelete ? (
                              <div className="flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTopic(topic.id)}
                                  className="text-[11px] font-black text-rose-700"
                                >
                                  تأكيد
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTopicId(null)}
                                  className="text-[11px] text-slate-500"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTopicId(topic.id)}
                                className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500"
                                title="حذف الموضوع"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selectedTopic && (
            <div className="rounded-3xl bg-white border border-slate-200 shadow-sm overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50/70 px-4 pt-3 flex flex-wrap gap-2">
                {(
                  [
                    { id: 'files', label: `ملفات وملازم (${topicFiles.length})`, icon: FileText },
                    {
                      id: 'examples',
                      label: `مسائل محلولة (${selectedTopic.solvedExamples.length})`,
                      icon: BookOpen,
                    },
                    {
                      id: 'flashcards',
                      label: `بطاقات قوانين (${selectedTopic.flashcards.length})`,
                      icon: Layers,
                    },
                    { id: 'video', label: 'شرح مرئي مركّز', icon: PlayCircle },
                  ] as Array<{ id: ContentTab; label: string; icon: any }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-black rounded-t-2xl border-b-2 transition-colors',
                        active
                          ? 'bg-white text-[#4D3C82] border-[#4D3C82]'
                          : 'text-slate-500 border-transparent hover:text-slate-800'
                      )}
                    >
                      <Icon className={cn('w-4 h-4', active ? 'text-[#F0B775]' : 'text-slate-400')} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 space-y-5">
                {activeTab === 'files' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-600 ml-1">تصنيف الملف:</span>
                        {EDUCATIONAL_FILE_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSelectedTag(tag)}
                            className={cn(
                              'px-3 py-1 rounded-full text-xs font-bold border transition-all',
                              selectedTag === tag
                                ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-[#8B85C9]'
                            )}
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                      {activeStorageProvider && activeStorageProvider !== 'none' && (
                        <span className="text-[11px] font-bold text-[#4D3C82] bg-[#8B85C9]/15 px-2.5 py-1 rounded-lg">
                          مسار التخزين: {activeStorageProvider === 'supabase' ? 'Supabase Storage' : 'Cloudflare R2'}
                        </span>
                      )}
                    </div>

                    <div
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingFile(true);
                      }}
                      onDragLeave={() => setIsDraggingFile(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingFile(false);
                        void handleUploadLinkedFile(e.dataTransfer.files);
                      }}
                      className={cn(
                        'cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-all',
                        isDraggingFile
                          ? 'border-[#4D3C82] bg-[#4D3C82]/8'
                          : 'border-[#8B85C9]/50 bg-[#8B85C9]/5 hover:bg-[#8B85C9]/10'
                      )}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.gif"
                        className="hidden"
                        onChange={(e) => void handleUploadLinkedFile(e.target.files)}
                      />
                      <Upload className="w-7 h-7 mx-auto text-[#4D3C82] mb-2" />
                      <p className="text-sm font-black text-slate-900">
                        اسحب وأفلت ملف PDF أو مستند أو صورة لربطه مباشرة بـ «{selectedTopic.title}»
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        التصنيف المحدد: <strong className="text-[#4D3C82]">{selectedTag}</strong> • مع تحويل تلقائي آمن إلى Supabase Storage عند الحاجة
                      </p>
                    </div>

                    {uploadProgress && (
                      <UploadProgressCard
                        fileName={uploadProgress.fileName}
                        uploadedBytes={uploadProgress.uploadedBytes}
                        totalBytes={uploadProgress.totalBytes}
                        percent={uploadProgress.percent}
                        speedBytesPerSec={uploadProgress.speedBytesPerSec}
                        etaSeconds={uploadProgress.etaSeconds}
                        currentChunk={uploadProgress.currentChunk}
                        totalChunks={uploadProgress.totalChunks}
                        stageText={uploadProgress.stageLabel}
                        stageTone={
                          uploadProgress.phase === 'completed'
                            ? 'completed'
                            : uploadProgress.phase === 'verifying_r2'
                              ? 'analyzing'
                              : 'uploading'
                        }
                      />
                    )}

                    {topicFiles.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400 font-bold">
                        لا توجد ملفات مرتبطة بهذا الموضوع حالياً.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden">
                        {topicFiles.map((file) => (
                          <div
                            key={file.id}
                            className="p-3.5 bg-white hover:bg-slate-50 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-xs sm:text-sm font-black text-slate-900 truncate">
                                {file.title}
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                                <span className="font-bold text-[#4D3C82]">{file.source_name}</span>
                                <span>•</span>
                                <span>{file.file_extension.toUpperCase()}</span>
                                <span>•</span>
                                <span>{formatFileSizeAr(file.size_bytes)}</span>
                                <span>•</span>
                                <span>
                                  {file.storage_provider === 'supabase' ? 'Supabase' : 'Cloudflare R2'}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => onPreviewFile(file)}
                                className="text-xs gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>معاينة</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => onDownloadFile(file)}
                                className="text-xs gap-1"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>تحميل</span>
                              </Button>
                              {confirmDeleteFileId === file.id ? (
                                <div className="flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await onDeleteFile(file.id);
                                      setConfirmDeleteFileId(null);
                                    }}
                                    className="font-black text-rose-700"
                                  >
                                    حذف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteFileId(null)}
                                    className="text-slate-500"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteFileId(file.id)}
                                  className="p-2 rounded-lg text-rose-500 hover:bg-rose-50"
                                  title="حذف الملف"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'examples' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500 font-bold">
                        بطاقات حل نموذجي مرتبة خطوة بخطوة مع تفسير «لماذا؟» وتحذير الأخطاء الشائعة.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          resetExampleForm();
                          setIsAddingExample(true);
                        }}
                        className="bg-[#4D3C82] text-white font-bold gap-1 shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة مسألة محلولة</span>
                      </Button>
                    </div>

                    {isAddingExample && (
                      <div className="rounded-2xl border border-[#8B85C9]/40 bg-[#8B85C9]/5 p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-black text-[#4D3C82] mb-1">
                              نص السؤال (يدعم LaTeX داخل $...$)
                            </label>
                            <textarea
                              value={exQuestion}
                              onChange={(e) => setExQuestion(e.target.value)}
                              rows={2}
                              placeholder="مثال: جد الجذور التربيعية للعدد المركب $z = 8 + 6i$"
                              className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-black text-[#4D3C82] mb-1">
                              وسم السنة الوزارية (اختياري)
                            </label>
                            <input
                              type="text"
                              value={exYear}
                              onChange={(e) => setExYear(e.target.value)}
                              placeholder="مثال: 2023 دور أول"
                              className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black text-[#4D3C82]">خطوات الحل المرتبة</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExSteps((prev) => [
                                  ...prev,
                                  {
                                    id: makeLocalId('s'),
                                    title: `الخطوة ${prev.length + 1}`,
                                    mathLatex: '',
                                    whyExplanation: '',
                                  },
                                ])
                              }
                              className="text-xs font-bold text-[#4D3C82] hover:underline"
                            >
                              + إضافة خطوة
                            </button>
                          </div>
                          {exSteps.map((step, sIdx) => (
                            <div key={step.id} className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={step.title}
                                  onChange={(e) =>
                                    setExSteps((prev) =>
                                      prev.map((s, i) => (i === sIdx ? { ...s, title: e.target.value } : s))
                                    )
                                  }
                                  placeholder="عنوان الخطوة"
                                  className="flex-1 p-2 rounded-lg border border-slate-200 text-xs font-bold"
                                />
                                {exSteps.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setExSteps((prev) => prev.filter((_, i) => i !== sIdx))}
                                    className="text-rose-500 p-1"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={step.mathLatex}
                                  onChange={(e) =>
                                    setExSteps((prev) =>
                                      prev.map((s, i) => (i === sIdx ? { ...s, mathLatex: e.target.value } : s))
                                    )
                                  }
                                  placeholder={'المعادلة بصيغة LaTeX (مثل \u2066$$x^2 - y^2 = 8$$\u2069)'}
                                  className="p-2 rounded-lg border border-slate-200 text-xs font-mono"
                                  dir="ltr"
                                />
                                <input
                                  type="text"
                                  value={step.whyExplanation}
                                  onChange={(e) =>
                                    setExSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === sIdx ? { ...s, whyExplanation: e.target.value } : s
                                      )
                                    )
                                  }
                                  placeholder="لماذا فعلنا هذه الخطوة؟"
                                  className="p-2 rounded-lg border border-slate-200 text-xs"
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div>
                          <label className="block text-[11px] font-black text-amber-800 mb-1">
                            ملاحظة الخطأ الشائع (اختياري)
                          </label>
                          <input
                            type="text"
                            value={exMistake}
                            onChange={(e) => setExMistake(e.target.value)}
                            placeholder="مثال: ينسى الكثير من الطلبة الإشارة السالبة عند أخذ الجذر..."
                            className="w-full p-2.5 rounded-xl border border-amber-200 bg-amber-50/50 text-xs"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={resetExampleForm}>
                            إلغاء
                          </Button>
                          <Button type="button" size="sm" className="bg-[#4D3C82] text-white" onClick={() => void handleSaveExample()}>
                            حفظ المسألة
                          </Button>
                        </div>
                      </div>
                    )}

                    {selectedTopic.solvedExamples.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400 font-bold">
                        لا توجد مسائل محلولة في هذا الموضوع بعد.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {selectedTopic.solvedExamples.map((card, cIdx) => (
                          <div key={card.id} className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                            <div className="p-4 bg-slate-50/80 border-b border-slate-100 flex items-start justify-between gap-3">
                              <div className="space-y-1.5 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] font-black bg-[#4D3C82] text-white px-2 py-0.5 rounded-md">
                                    مثال {cIdx + 1}
                                  </span>
                                  {card.ministerialYear && (
                                    <span className="text-[11px] font-bold bg-[#F0B775]/25 text-[#4D3C82] px-2.5 py-0.5 rounded-md">
                                      {card.ministerialYear}
                                    </span>
                                  )}
                                </div>
                                <div className="text-sm font-black text-slate-900">
                                  <MathMarkdown content={card.question} />
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditExample(card)}
                                  className="p-1.5 rounded-lg text-[#4D3C82] hover:bg-white"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteExample(card.id)}
                                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="p-4 space-y-2.5">
                              {card.steps.map((step, sIdx) => (
                                <div key={step.id} className="flex gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                  <span className="w-6 h-6 rounded-full bg-[#8B85C9]/20 text-[#4D3C82] text-[11px] font-black flex items-center justify-center shrink-0">
                                    {sIdx + 1}
                                  </span>
                                  <div className="space-y-1 flex-1 min-w-0">
                                    <div className="text-xs font-black text-[#4D3C82]">{step.title}</div>
                                    {step.mathLatex && (
                                      <div className="text-sm text-slate-900 overflow-x-auto">
                                        <MathMarkdown content={step.mathLatex} />
                                      </div>
                                    )}
                                    {step.whyExplanation && (
                                      <p className="text-xs text-slate-600">{step.whyExplanation}</p>
                                    )}
                                  </div>
                                </div>
                              ))}
                              {card.commonMistake && (
                                <div className="p-3 rounded-xl bg-[#F0B775]/15 border border-[#F0B775]/50 text-xs text-slate-800 flex items-start gap-2">
                                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                  <div>
                                    <strong className="text-amber-900">خطأ شائع: </strong>
                                    {card.commonMistake}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'flashcards' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500 font-bold">
                        اضغط على أي بطاقة لقلبها ومشاهدة القانون والمثال التطبيقي.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          resetCardForm();
                          setIsAddingCard(true);
                        }}
                        className="bg-[#4D3C82] text-white font-bold gap-1 shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة بطاقة قانون</span>
                      </Button>
                    </div>

                    {isAddingCard && (
                      <div className="rounded-2xl border border-[#8B85C9]/40 bg-[#8B85C9]/5 p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-black text-[#4D3C82] mb-1">
                              الوجه الأمامي (السؤال أو اسم القانون)
                            </label>
                            <input
                              type="text"
                              value={fcFront}
                              onChange={(e) => setFcFront(e.target.value)}
                              placeholder="مثال: صيغة مبرهنة ديموافر"
                              className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-black text-[#4D3C82] mb-1">
                              الوجه الخلفي (القانون بصيغة LaTeX)
                            </label>
                            <input
                              type="text"
                              value={fcBack}
                              onChange={(e) => setFcBack(e.target.value)}
                              placeholder="$$(\cos\theta + i\sin\theta)^n = \cos(n\theta) + i\sin(n\theta)$$"
                              className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                              dir="ltr"
                            />
                          </div>
                        </div>
                        <input
                          type="text"
                          value={fcExample}
                          onChange={(e) => setFcExample(e.target.value)}
                          placeholder="مثال تطبيقي سريع (اختياري)"
                          className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                        />
                        <div className="flex justify-end gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={resetCardForm}>
                            إلغاء
                          </Button>
                          <Button type="button" size="sm" className="bg-[#4D3C82] text-white" onClick={() => void handleSaveCard()}>
                            حفظ البطاقة
                          </Button>
                        </div>
                      </div>
                    )}

                    {selectedTopic.flashcards.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400 font-bold">
                        لا توجد بطاقات قوانين في هذا الموضوع بعد.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {selectedTopic.flashcards.map((card) => {
                          const flipped = flippedCardIds.has(card.id);
                          return (
                            <div
                              key={card.id}
                              onClick={() => toggleFlipCard(card.id)}
                              className={cn(
                                'cursor-pointer rounded-2xl border p-5 min-h-[150px] flex flex-col justify-between transition-all shadow-xs',
                                flipped
                                  ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                                  : 'bg-white text-slate-900 border-[#8B85C9]/30 hover:border-[#4D3C82]/50'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                                <span className={flipped ? 'text-[#F0B775]' : 'text-[#8B85C9]'}>
                                  {flipped ? 'القانون والنتيجة' : 'وجه البطاقة'}
                                </span>
                                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => toggleFlipCard(card.id)}
                                    className={cn('p-1 rounded', flipped ? 'hover:bg-white/10' : 'hover:bg-slate-100')}
                                    title="قلب البطاقة"
                                  >
                                    <RotateCw className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditCard(card)}
                                    className={cn('p-1 rounded', flipped ? 'hover:bg-white/10' : 'hover:bg-slate-100')}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCard(card.id)}
                                    className={cn('p-1 rounded', flipped ? 'hover:bg-white/10 text-rose-200' : 'hover:bg-rose-50 text-rose-500')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="my-3 text-center">
                                {flipped ? (
                                  <div className="space-y-2 text-white [&_.katex]:text-white">
                                    <MathMarkdown content={card.backLatex} />
                                    {card.example && (
                                      <div className="text-xs text-white/85 pt-2 border-t border-white/15">
                                        <MathMarkdown content={card.example} inline />
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="text-sm font-black text-slate-900">
                                    <MathMarkdown content={card.front} inline />
                                  </div>
                                )}
                              </div>

                              <div className={cn('text-[10px] text-center', flipped ? 'text-white/60' : 'text-slate-400')}>
                                اضغط للقلب
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'video' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-black text-[#4D3C82] mb-1">
                          رابط الفيديو (YouTube أو رابط مباشر آمن)
                        </label>
                        <input
                          type="url"
                          value={videoUrl}
                          onChange={(e) => setVideoUrl(e.target.value)}
                          placeholder="https://www.youtube.com/watch?v=..."
                          className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-black text-[#4D3C82] mb-1">
                          عنوان الشرح المرئي
                        </label>
                        <input
                          type="text"
                          value={videoTitle}
                          onChange={(e) => setVideoTitle(e.target.value)}
                          placeholder="مثال: حلول الأسئلة الوزارية لمبرهنة ديموافر"
                          className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-[#4D3C82] flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#F0B775]" />
                          <span>محطات زمنية رئيسية (اختياري)</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setVideoTimestamps((prev) => [
                              ...prev,
                              { id: makeLocalId('ts'), time: '00:00', label: '' },
                            ])
                          }
                          className="text-xs font-bold text-[#4D3C82] hover:underline"
                        >
                          + إضافة محطة زمنية
                        </button>
                      </div>

                      {videoTimestamps.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          أضف توقيتات لمساعدة الطالب على القفز مباشرة إلى الفكرة أو السؤال المهم.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {videoTimestamps.map((ts, tIdx) => (
                            <div key={ts.id} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={ts.time}
                                onChange={(e) =>
                                  setVideoTimestamps((prev) =>
                                    prev.map((item, i) =>
                                      i === tIdx ? { ...item, time: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="02:45"
                                className="w-24 p-2 rounded-xl border border-slate-200 text-xs font-mono text-center"
                                dir="ltr"
                              />
                              <input
                                type="text"
                                value={ts.label}
                                onChange={(e) =>
                                  setVideoTimestamps((prev) =>
                                    prev.map((item, i) =>
                                      i === tIdx ? { ...item, label: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="عنوان الفقرة (مثل: إيجاد المقياس والسعة الأساسية)"
                                className="flex-1 p-2 rounded-xl border border-slate-200 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setVideoTimestamps((prev) => prev.filter((_, i) => i !== tIdx))
                                }
                                className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        disabled={isSavingVideo}
                        onClick={() => void handleSaveVideo()}
                        className="bg-[#4D3C82] hover:bg-[#3d2f6a] text-white font-bold gap-2"
                      >
                        {isSavingVideo ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4 text-[#F0B775]" />
                        )}
                        <span>حفظ الشرح المرئي</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <AiCurriculumStructurerModal
        isOpen={isAiModalOpen}
        chapter={selectedChapter}
        onClose={() => setIsAiModalOpen(false)}
        onSaved={(count) => {
          void loadTopics();
          notify(`تم تفصيل وحفظ ${count} مواضيع بنجاح في ${selectedChapter.shortTitle}.`);
        }}
      />
    </div>
  );
}
