import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Circle,
  Layers,
  ListChecks,
  MessageSquareText,
  Target,
} from 'lucide-react';
import type {
  IraqiMathChapterSeed,
  StructuredCurriculumTopic,
} from '../../lib/curriculum/iraqiMathChapters';
import type {
  EducationalFileRecord,
  EducationalSignedUrlResponse,
} from '../../types/educationalFiles';
import {
  computeTopicMastery,
  type StudentCurriculumProgressState,
} from '../../services/studentCurriculumService';
import { educationalFilesService } from '../../services/educationalFilesService';
import { EducationalFilePreviewModal } from '../files/EducationalFilePreviewModal';
import { LessonOverviewTab } from './LessonOverviewTab';
import { StepByStepSolverTab } from './StepByStepSolverTab';
import { FlashcardsDeckTab } from './FlashcardsDeckTab';
import { QuickCheckTab } from './QuickCheckTab';
import { TopicQaMemoryTab } from './TopicQaMemoryTab';

export type LessonWorkspaceTabKey = 'overview' | 'solver' | 'flashcards' | 'quiz' | 'qa';

interface TopicLessonWorkspaceProps {
  chapter: IraqiMathChapterSeed;
  topic: StructuredCurriculumTopic;
  chapterFiles: EducationalFileRecord[];
  isLoadingFiles: boolean;
  filesNotice?: string | null;
  progress: StudentCurriculumProgressState;
  activeTab: LessonWorkspaceTabKey;
  onTabChange: (tab: LessonWorkspaceTabKey) => void;
  onToggleComplete: (topicId: string) => void;
  onToggleBookmark: (topicId: string) => void;
  onRateFlashcard: (cardId: string, rating: 'know' | 'review') => void;
  onRecordQuickCheck: (topicId: string, score: number, total: number) => void;
}

function normalizeForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

export function TopicLessonWorkspace({
  chapter,
  topic,
  chapterFiles,
  isLoadingFiles,
  filesNotice,
  progress,
  activeTab,
  onTabChange,
  onToggleComplete,
  onToggleBookmark,
  onRateFlashcard,
  onRecordQuickCheck,
}: TopicLessonWorkspaceProps) {
  const navigate = useNavigate();

  const [previewFile, setPreviewFile] = useState<EducationalFileRecord | null>(null);
  const [previewSigned, setPreviewSigned] = useState<EducationalSignedUrlResponse | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const isCompleted = progress.completedTopicIds.includes(topic.id);
  const isBookmarked = progress.bookmarkedTopicIds.includes(topic.id);
  const masteryPercent = useMemo(
    () => computeTopicMastery(topic, progress),
    [topic, progress]
  );

  const relevantFiles = useMemo(() => {
    if (chapterFiles.length === 0) return [];
    const normTitle = normalizeForMatch(topic.title);
    const topicTokens = normTitle.split(/\s+/).filter((w) => w.length >= 3);
    const topicMatches = chapterFiles.filter((f) => {
      if (f.lesson_id && f.lesson_id === topic.id) return true;
      const hay = normalizeForMatch(`${f.topic} ${f.lecture_name || ''} ${f.title}`);
      if (normTitle && hay.includes(normTitle)) return true;
      return topicTokens.length > 0 && topicTokens.some((tok) => hay.includes(tok));
    });
    return topicMatches.length > 0 ? topicMatches : chapterFiles;
  }, [chapterFiles, topic.id, topic.title]);

  const handleOpenPreview = async (file: EducationalFileRecord) => {
    setPreviewFile(file);
    setPreviewSigned(null);
    setPreviewError(null);
    setIsPreviewLoading(true);
    try {
      const signed = await educationalFilesService.getSignedUrl(file.id, 'inline');
      setPreviewSigned(signed);
    } catch (err: any) {
      setPreviewError(err?.message || 'تعذر إنشاء رابط المعاينة الآمن.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleDownloadFile = async (file: EducationalFileRecord) => {
    try {
      const signed = await educationalFilesService.getSignedUrl(file.id, 'attachment');
      const a = document.createElement('a');
      a.href = signed.url;
      a.download = signed.fileName || file.original_filename;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: any) {
      setToastMsg(err?.message || 'تعذر تنزيل الملف حالياً.');
    }
  };

  const navigateToAiTutor = (customQuestion?: string) => {
    const qs = new URLSearchParams();
    qs.set('chapterId', chapter.id);
    qs.set('topic', topic.title);
    if (customQuestion) {
      qs.set('question', customQuestion);
    }
    navigate(`/student/ai-tutor?${qs.toString()}`);
  };

  const tabs: {
    key: LessonWorkspaceTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { key: 'overview', label: 'الشرح والملخصات', icon: BookOpen },
    {
      key: 'solver',
      label: 'الحلول خطوة بخطوة',
      icon: ListChecks,
      count: topic.solvedExamples?.length || 0,
    },
    {
      key: 'flashcards',
      label: 'بطاقات القوانين',
      icon: Layers,
      count: topic.flashcards?.length || 0,
    },
    { key: 'quiz', label: 'اختبار سريع وتدريب', icon: Target },
    { key: 'qa', label: 'أسئلة الطلبة الموثّقة', icon: MessageSquareText },
  ];

  return (
    <div className="space-y-6">
      <header className="bg-white rounded-2xl border border-[#8B85C9]/20 p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[#8B85C9] flex-wrap">
              <span>{chapter.shortTitle}</span>
              <span className="text-slate-300">/</span>
              <span className="text-[#4D3C82] tabular-nums">
                الدرس {topic.order + 1}
              </span>
            </div>
            <h1 className="text-2xl sm:text-[26px] font-bold font-cairo text-[#2A2048] leading-snug">
              {topic.title}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleBookmark(topic.id)}
              aria-pressed={isBookmarked}
              title={isBookmarked ? 'إزالة من المفضلة' : 'حفظ للمراجعة لاحقاً'}
              className={`h-10 w-10 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer ${
                isBookmarked
                  ? 'bg-[#F0B775]/25 border-[#F0B775] text-[#8A5010]'
                  : 'bg-white border-[#8B85C9]/25 text-slate-500 hover:text-[#4D3C82] hover:border-[#4D3C82]/40'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => onToggleComplete(topic.id)}
              className={`h-10 px-4 rounded-xl border inline-flex items-center gap-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                isCompleted
                  ? 'bg-[#4D3C82] text-white border-[#4D3C82] hover:bg-[#3F316D]'
                  : 'bg-white text-[#4D3C82] border-[#8B85C9]/35 hover:bg-[#F8F7FC]'
              }`}
            >
              {isCompleted ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  مكتمل
                </>
              ) : (
                <>
                  <Circle className="w-4 h-4" />
                  تحديد كمكتمل
                </>
              )}
            </button>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">مستوى الإتقان التقديري لهذا الدرس</span>
            <span className="font-bold text-[#4D3C82] tabular-nums">{masteryPercent}%</span>
          </div>
          <div className="h-2 w-full bg-[#ECE9F6] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 ease-out"
              style={{
                width: `${masteryPercent}%`,
                backgroundColor: masteryPercent >= 75 ? '#4D3C82' : masteryPercent >= 35 ? '#8B85C9' : '#F0B775',
              }}
            />
          </div>
        </div>
      </header>

      <nav
        aria-label="أقسام الدرس"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#8B85C9]/18 scrollbar-none"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onTabChange(tab.key)}
              className={`relative inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap rounded-t-xl transition-colors cursor-pointer shrink-0 ${
                active
                  ? 'text-[#4D3C82] bg-white border border-b-white border-[#8B85C9]/25 -mb-[1px]'
                  : 'text-slate-500 hover:text-[#4D3C82] hover:bg-white/60 border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`text-[11px] tabular-nums px-1.5 py-0.2 rounded-md ${
                    active ? 'bg-[#4D3C82]/10 text-[#4D3C82]' : 'bg-slate-200/70 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {toastMsg && (
        <div
          role="status"
          className="rounded-xl bg-[#F0B775]/20 border border-[#F0B775]/50 px-4 py-2.5 text-xs font-semibold text-[#5C3408]"
        >
          {toastMsg}
        </div>
      )}

      <div className="min-h-[320px]">
        {activeTab === 'overview' && (
          <LessonOverviewTab
            topic={topic}
            chapterTitle={chapter.title}
            files={relevantFiles}
            isLoadingFiles={isLoadingFiles}
            filesNotice={filesNotice}
            onPreviewFile={handleOpenPreview}
            onDownloadFile={handleDownloadFile}
            onAskTutor={() => navigateToAiTutor(`اشرح لي بإيجاز ووضوح أساسيات درس: ${topic.title}`)}
          />
        )}

        {activeTab === 'solver' && (
          <StepByStepSolverTab
            topic={topic}
            chapterId={chapter.id}
            onAskTutorWithQuestion={(prompt) => navigateToAiTutor(prompt)}
          />
        )}

        {activeTab === 'flashcards' && (
          <FlashcardsDeckTab
            topic={topic}
            ratings={progress.flashcardRatings}
            onRateCard={onRateFlashcard}
          />
        )}

        {activeTab === 'quiz' && (
          <QuickCheckTab
            topicId={topic.id}
            topicTitle={topic.title}
            chapterId={chapter.id}
            previousScore={progress.quickCheckScores[topic.id]}
            onScoreRecorded={(score, total) => onRecordQuickCheck(topic.id, score, total)}
          />
        )}

        {activeTab === 'qa' && (
          <TopicQaMemoryTab
            topicId={topic.id}
            topicTitle={topic.title}
            chapterId={chapter.id}
            onAskTutor={() =>
              navigateToAiTutor(`لدي سؤال حول درس (${topic.title}) في ${chapter.shortTitle}: `)
            }
          />
        )}
      </div>

      {previewFile && (
        <EducationalFilePreviewModal
          file={previewFile}
          signedData={previewSigned}
          isLoading={isPreviewLoading}
          error={previewError}
          onDownloadTemporary={handleDownloadFile}
          onClose={() => {
            setPreviewFile(null);
            setPreviewSigned(null);
            setPreviewError(null);
          }}
        />
      )}
    </div>
  );
}
