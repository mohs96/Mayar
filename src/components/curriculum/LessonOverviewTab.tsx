import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Play,
  Sparkles,
  Video,
} from 'lucide-react';
import type { StructuredCurriculumTopic } from '../../lib/curriculum/iraqiMathChapters';
import type { EducationalFileRecord } from '../../types/educationalFiles';
import { MathMarkdown } from '../ui/MathMarkdown';
import { formatFileSizeAr } from '../../services/chunkedUploadService';

interface LessonOverviewTabProps {
  topic: StructuredCurriculumTopic;
  chapterTitle: string;
  files: EducationalFileRecord[];
  isLoadingFiles: boolean;
  filesNotice?: string | null;
  onPreviewFile: (file: EducationalFileRecord) => void;
  onDownloadFile: (file: EducationalFileRecord) => void;
  onAskTutor: () => void;
}

function parseTimestampToSeconds(raw: string): number {
  const parts = String(raw || '')
    .trim()
    .split(':')
    .map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function getYouTubeId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) {
      const id = parsed.pathname.replace('/', '').trim();
      return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;
      const match = parsed.pathname.match(/\/(?:embed|shorts)\/([a-zA-Z0-9_-]{6,20})/);
      return match ? match[1] : null;
    }
    return null;
  } catch {
    return null;
  }
}

function isDirectVideoFile(url: string): boolean {
  try {
    const p = new URL(url).pathname.toLowerCase();
    return p.endsWith('.mp4') || p.endsWith('.webm') || p.endsWith('.ogg');
  } catch {
    return false;
  }
}

function getFileRoleBadge(file: EducationalFileRecord): { label: string; className: string } {
  const haystack = `${file.title} ${file.topic} ${file.source_type} ${file.source_name}`.toLowerCase();
  if (file.source_type === 'ministerial' || haystack.includes('وزاري') || haystack.includes('وزاريات')) {
    return {
      label: 'وزاريات',
      className: 'bg-[#F0B775]/20 text-[#5C3408] border border-[#F0B775]/40',
    };
  }
  if (haystack.includes('ملخص') || haystack.includes('قوانين') || file.source_type === 'reference') {
    return {
      label: 'ملخص',
      className: 'bg-[#8B85C9]/15 text-[#4D3C82] border border-[#8B85C9]/30',
    };
  }
  return {
    label: 'ملزمة شرح',
    className: 'bg-[#4D3C82]/8 text-[#4D3C82] border border-[#4D3C82]/20',
  };
}

export function LessonOverviewTab({
  topic,
  chapterTitle,
  files,
  isLoadingFiles,
  filesNotice,
  onPreviewFile,
  onDownloadFile,
  onAskTutor,
}: LessonOverviewTabProps) {
  const [seekSeconds, setSeekSeconds] = useState<number>(0);

  const video = topic.videoWalkthrough;
  const ytId = useMemo(() => (video?.url ? getYouTubeId(video.url) : null), [video?.url]);
  const directVideo = useMemo(
    () => (video?.url ? isDirectVideoFile(video.url) : false),
    [video?.url]
  );

  const embedUrl = ytId
    ? `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1${
        seekSeconds > 0 ? `&start=${seekSeconds}&autoplay=1` : ''
      }`
    : null;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold font-cairo text-[#2A2048] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#4D3C82]" />
            ملخص المفاهيم الأساسية
          </h2>
          <button
            type="button"
            onClick={onAskTutor}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4D3C82] hover:text-[#3A2D66] px-3 py-1.5 rounded-lg border border-[#8B85C9]/30 bg-white hover:bg-[#F8F7FC] transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            تبسيط إضافي من المعلم الذكي
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-6 sm:p-7">
          {topic.summary ? (
            <div className="text-[15px] leading-[1.85] text-slate-700">
              <MathMarkdown content={topic.summary} />
            </div>
          ) : (
            <div className="py-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-600">
                لم يتم إضافة ملخص نصّي لهذا الدرس بعد.
              </p>
              <p className="text-xs text-slate-500">
                يمكنك تصفح الملازم المرفقة أدناه أو طلب شرح فوري ومبسّط من المعلم الذكي.
              </p>
            </div>
          )}
        </div>
      </section>

      {video?.url && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold font-cairo text-[#2A2048] flex items-center gap-2">
            <Video className="w-5 h-5 text-[#4D3C82]" />
            {video.title || 'شرح الفيديو الموجّه'}
          </h2>

          <div className="bg-white rounded-2xl border border-[#8B85C9]/20 overflow-hidden">
            {embedUrl ? (
              <div className="aspect-video w-full bg-[#1C1630]">
                <iframe
                  key={embedUrl}
                  src={embedUrl}
                  title={video.title || topic.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  loading="lazy"
                />
              </div>
            ) : directVideo ? (
              <video
                key={video.url}
                src={video.url}
                controls
                preload="metadata"
                className="w-full aspect-video bg-[#1C1630]"
              />
            ) : (
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#F8F7FC]/70">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#4D3C82]/10 text-[#4D3C82] flex items-center justify-center shrink-0">
                    <Play className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#2A2048]">
                      {video.title || 'مشاهدة الشرح المرئي للدرس'}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{chapterTitle}</p>
                  </div>
                </div>
                <a
                  href={video.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#4D3C82] text-white text-sm font-semibold hover:bg-[#3F316D] transition-colors shrink-0"
                >
                  فتح الفيديو
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            )}

            {Array.isArray(video.timestamps) && video.timestamps.length > 0 && (
              <div className="p-4 sm:p-5 border-t border-[#8B85C9]/15 bg-[#F8F7FC]/50">
                <p className="text-xs font-semibold text-slate-500 mb-3">
                  الانتقال السريع إلى فقرات الشرح
                </p>
                <div className="flex flex-wrap gap-2">
                  {video.timestamps.map((ts) => {
                    const sec = parseTimestampToSeconds(ts.time);
                    const isActive = seekSeconds === sec && sec > 0;
                    return (
                      <button
                        key={ts.id}
                        type="button"
                        onClick={() => {
                          if (ytId) {
                            setSeekSeconds(sec);
                          }
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          ytId ? 'cursor-pointer' : 'cursor-default'
                        } ${
                          isActive
                            ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                            : 'bg-white text-slate-700 border-[#8B85C9]/25 hover:border-[#4D3C82]/40 hover:text-[#4D3C82]'
                        }`}
                      >
                        <span className="font-mono tabular-nums text-[11px] opacity-80">
                          {ts.time}
                        </span>
                        <span>{ts.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold font-cairo text-[#2A2048] flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#4D3C82]" />
            الملازم وأوراق الوزاريات المرفقة
          </h2>
          {files.length > 0 && (
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {files.length} ملف
            </span>
          )}
        </div>

        {isLoadingFiles ? (
          <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-6 grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-[#F8F7FC] animate-pulse" />
            ))}
          </div>
        ) : filesNotice ? (
          <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-6 text-center">
            <p className="text-sm text-slate-600">{filesNotice}</p>
          </div>
        ) : files.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#8B85C9]/20 p-8 text-center space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#F8F7FC] text-[#8B85C9] flex items-center justify-center mx-auto">
              <FileText className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#2A2048]">
              لا توجد ملازم مرفقة لهذا الموضوع حالياً
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              سيظهر هنا أي ملف PDF أو ملخص قوانين أو ورقة وزاريات فور نشرها من قِبل الإدارة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {files.map((file) => {
              const roleBadge = getFileRoleBadge(file);
              const isImg = file.file_category === 'image';
              return (
                <div
                  key={file.id}
                  className="bg-white rounded-2xl border border-[#8B85C9]/20 p-4 flex flex-col justify-between gap-4 hover:border-[#8B85C9]/45 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#F8F7FC] border border-[#8B85C9]/20 text-[#4D3C82] flex items-center justify-center shrink-0">
                      {isImg ? <ImageIcon className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${roleBadge.className}`}
                        >
                          {roleBadge.label}
                        </span>
                        <span className="text-[11px] text-slate-500 uppercase font-mono tabular-nums">
                          {file.file_extension.replace('.', '')} · {formatFileSizeAr(file.size_bytes)}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[#2A2048] line-clamp-2 leading-snug">
                        {file.title || file.original_filename}
                      </h3>
                      {(file.page_range || file.source_name) && (
                        <p className="text-xs text-slate-500 truncate">
                          {[file.source_name, file.page_range ? `ص ${file.page_range}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-[#8B85C9]/12">
                    <button
                      type="button"
                      onClick={() => onPreviewFile(file)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-semibold hover:bg-[#3F316D] transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      معاينة سريعة
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadFile(file)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#8B85C9]/30 bg-white text-[#4D3C82] text-xs font-semibold hover:bg-[#F8F7FC] transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      تحميل
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
