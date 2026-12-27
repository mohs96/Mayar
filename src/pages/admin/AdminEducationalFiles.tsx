import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cloud,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Button, cn } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { UploadProgressCard } from '../../components/ui/UploadProgressCard';
import { EducationalFilePreviewModal } from '../../components/files/EducationalFilePreviewModal';
import { CurriculumStructurerWorkspace } from '../../components/admin/CurriculumStructurerWorkspace';
import { curriculumService } from '../../services/curriculumService';
import { educationalFilesService, validateEducationalFileLocally } from '../../services/educationalFilesService';
import { formatFileSizeAr } from '../../services/chunkedUploadService';
import type { Chapter, Lesson } from '../../types';
import type {
  EducationalFileCategory,
  EducationalFileRecord,
  EducationalFileUploadProgress,
  EducationalFileVisibility,
  EducationalSignedUrlResponse,
  EducationalSourceType,
} from '../../types/educationalFiles';

interface QueuedFileItem {
  queueId: string;
  file: File;
  title: string;
  sourceName: string;
  pageNumber: string;
  topic: string;
  status: 'queued' | 'uploading' | 'completed' | 'error' | 'cancelled';
  progress: EducationalFileUploadProgress | null;
  error?: string;
}

const SOURCE_TYPE_LABELS: Record<EducationalSourceType, string> = {
  textbook: 'الكتاب المنهجي الرسمي',
  teacher_notes: 'ملزمة / محاضرة الأستاذ',
  ministerial: 'الأسئلة الوزارية',
  worksheet: 'ورقة عمل / واجب',
  solution: 'نموذج حل تفصيلي',
  reference: 'مرجع إثرائي',
  other: 'مصدر تعليمي آخر',
};

const SUBJECT_OPTIONS = [
  'الرياضيات (السادس العلمي)',
  'الفيزياء (السادس العلمي)',
  'الكيمياء (السادس العلمي)',
  'الأحياء (السادس العلمي)',
  'اللغة العربية',
  'اللغة الإنكليزية',
];

export interface SafeEducationalFilesStatus {
  enabled: boolean;
  studentPreviewsEnabled: boolean;
  r2Configured?: boolean;
  supabaseStorageReady?: boolean;
  activeStorageProvider?: 'cloudflare_r2' | 'supabase' | 'none';
  missingR2Env?: string[];
  allowedExtensions: string[];
  limits: {
    pdfMaxBytes: number | null;
    docxMaxBytes: number | null;
    imageMaxBytes: number | null;
  };
}

function parsePositiveLimit(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Strictly validates and extracts ONLY the hardened status fields.
 */
export function parseSafeEducationalFilesStatus(raw: unknown): SafeEducationalFilesStatus | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== 'boolean') {
    return null;
  }

  const studentPreviewsEnabled =
    typeof obj.studentPreviewsEnabled === 'boolean' ? obj.studentPreviewsEnabled : false;

  const allowedExtensions: string[] = [];
  if (Array.isArray(obj.allowedExtensions)) {
    const seen = new Set<string>();
    for (const item of obj.allowedExtensions) {
      if (typeof item !== 'string') continue;
      const ext = item.trim().toLowerCase();
      if (/^\.[a-z0-9]{1,10}$/.test(ext) && !seen.has(ext)) {
        seen.add(ext);
        allowedExtensions.push(ext);
        if (allowedExtensions.length >= 20) break;
      }
    }
  }

  const rawLimits =
    obj.limits && typeof obj.limits === 'object' && !Array.isArray(obj.limits)
      ? (obj.limits as Record<string, unknown>)
      : {};

  const activeStorageProvider =
    obj.activeStorageProvider === 'cloudflare_r2' ||
    obj.activeStorageProvider === 'supabase' ||
    obj.activeStorageProvider === 'none'
      ? obj.activeStorageProvider
      : undefined;

  const missingR2Env = Array.isArray(obj.missingR2Env)
    ? obj.missingR2Env.filter((k): k is string => typeof k === 'string' && /^[A-Z0-9_]{2,64}$/.test(k))
    : undefined;

  return {
    enabled: obj.enabled,
    studentPreviewsEnabled,
    ...(typeof obj.r2Configured === 'boolean' ? { r2Configured: obj.r2Configured } : {}),
    ...(typeof obj.supabaseStorageReady === 'boolean' ? { supabaseStorageReady: obj.supabaseStorageReady } : {}),
    ...(activeStorageProvider ? { activeStorageProvider } : {}),
    ...(missingR2Env ? { missingR2Env } : {}),
    allowedExtensions,
    limits: {
      pdfMaxBytes: parsePositiveLimit(rawLimits.pdfMaxBytes),
      docxMaxBytes: parsePositiveLimit(rawLimits.docxMaxBytes),
      imageMaxBytes: parsePositiveLimit(rawLimits.imageMaxBytes),
    },
  };
}

function formatSafeLimit(bytes: number | null): string {
  return bytes !== null ? formatFileSizeAr(bytes) : 'غير محدد';
}

export function AdminEducationalFiles() {
  const [viewMode, setViewMode] = useState<'structurer' | 'files'>('structurer');
  const [sysStatus, setSysStatus] = useState<SafeEducationalFilesStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [files, setFiles] = useState<EducationalFileRecord[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(true);

  // Curriculum Classification Data
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);

  // Upload Form Classification & Provenance State
  const [subjectName, setSubjectName] = useState('الرياضيات (السادس العلمي)');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [customChapterName, setCustomChapterName] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [customLectureName, setCustomLectureName] = useState('');
  const [topic, setTopic] = useState('');
  const [sourceType, setSourceType] = useState<EducationalSourceType>('textbook');
  const [sourceName, setSourceName] = useState('كتاب الرياضيات - السادس العلمي');
  const [defaultPageNumber, setDefaultPageNumber] = useState('');
  const [defaultPageRange, setDefaultPageRange] = useState('');
  const [visibility, setVisibility] = useState<EducationalFileVisibility>('published');

  // Multi-File Upload Queue
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const queueAbortMapRef = useRef<Map<string, AbortController>>(new Map());
  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [isUploadingQueue, setIsUploadingQueue] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<'all' | EducationalFileCategory>('all');
  const [filterChapterId, setFilterChapterId] = useState('all');
  const [filterVisibility, setFilterVisibility] = useState<'all' | EducationalFileVisibility>('all');

  // Feedback
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Replace / Edit / Delete / Preview states
  const [replaceTarget, setReplaceTarget] = useState<EducationalFileRecord | null>(null);
  const [replaceProgress, setReplaceProgress] = useState<EducationalFileUploadProgress | null>(null);
  const replaceAbortRef = useRef<AbortController | null>(null);
  const [editingFile, setEditingFile] = useState<EducationalFileRecord | null>(null);
  const [editPatch, setEditPatch] = useState({
    title: '',
    subjectName: '',
    chapterId: '',
    chapterName: '',
    lessonId: '',
    lectureName: '',
    topic: '',
    sourceType: 'textbook' as EducationalSourceType,
    sourceName: '',
    pageNumber: '',
    pageRange: '',
    visibility: 'published' as EducationalFileVisibility,
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Secure Preview Modal
  const [previewFile, setPreviewFile] = useState<EducationalFileRecord | null>(null);
  const [previewSigned, setPreviewSigned] = useState<EducationalSignedUrlResponse | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    void loadInitial();
  }, []);

  useEffect(() => {
    if (!selectedChapterId) {
      setLessons([]);
      setSelectedLessonId('');
      return;
    }
    curriculumService
      .getLessonsByChapter(selectedChapterId, true)
      .then((list) => {
        setLessons(list);
        if (list.length > 0) {
          setSelectedLessonId(list[0].id);
        } else {
          setSelectedLessonId('');
        }
      })
      .catch(() => {
        setLessons([]);
      });
  }, [selectedChapterId]);

  const hasMountedFilterEffectRef = useRef(false);

  async function loadStatusAndFiles() {
    setIsLoadingStatus(true);
    setStatusError(null);
    setIsLoadingFiles(true);
    try {
      const rawStatus = await educationalFilesService.getStatus();
      const parsed = parseSafeEducationalFilesStatus(rawStatus);
      if (!parsed) {
        setSysStatus(null);
        setFiles([]);
        setStatusError('تعذر قراءة حالة خدمة الملفات التعليمية بسبب استجابة غير صالحة من الخادم.');
        return;
      }
      setSysStatus(parsed);
      if (!parsed.enabled) {
        setFiles([]);
        return;
      }
      await refreshFilesList();
    } catch {
      setSysStatus(null);
      setFiles([]);
      setStatusError('تعذر التحقق من حالة خدمة الملفات التعليمية حالياً. يرجى إعادة المحاولة.');
    } finally {
      setIsLoadingStatus(false);
      setIsLoadingFiles(false);
    }
  }

  async function loadInitial() {
    const chPromise = curriculumService.getChapters(true).catch(() => [] as Chapter[]);
    await Promise.all([
      loadStatusAndFiles(),
      chPromise.then((chList) => {
        setChapters(chList);
        if (chList.length > 0) {
          setSelectedChapterId(chList[0].id);
        }
      }),
    ]);
  }

  async function refreshFilesList() {
    setIsLoadingFiles(true);
    try {
      const res = await educationalFilesService.listFiles({
        category: filterCategory,
        chapterId: filterChapterId,
        visibility: filterVisibility,
        search: searchQuery,
        limit: 100,
      });
      setFiles(res.files);
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر جلب الملفات التعليمية.');
    } finally {
      setIsLoadingFiles(false);
    }
  }

  useEffect(() => {
    if (!hasMountedFilterEffectRef.current) {
      hasMountedFilterEffectRef.current = true;
      return;
    }
    if (!sysStatus?.enabled) return;
    const t = setTimeout(() => {
      void refreshFilesList();
    }, 220);
    return () => clearTimeout(t);
  }, [filterCategory, filterChapterId, filterVisibility, searchQuery, sysStatus?.enabled]);

  const resolvedChapterName = useMemo(() => {
    const matched = chapters.find((c) => c.id === selectedChapterId);
    return customChapterName.trim() || matched?.title || '';
  }, [chapters, selectedChapterId, customChapterName]);

  const resolvedLectureName = useMemo(() => {
    const matched = lessons.find((l) => l.id === selectedLessonId);
    return customLectureName.trim() || matched?.title || '';
  }, [lessons, selectedLessonId, customLectureName]);

  const handleAddFilesToQueue = async (incoming: FileList | File[]) => {
    setBannerError(null);
    const list = Array.from(incoming || []);
    if (list.length === 0) return;

    const accepted: QueuedFileItem[] = [];
    const errors: string[] = [];

    for (const file of list) {
      try {
        await validateEducationalFileLocally(file);
        accepted.push({
          queueId: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
          title: file.name.replace(/\.[^.]+$/, ''),
          sourceName: sourceName.trim() || 'المصدر الرسمي',
          pageNumber: defaultPageNumber,
          topic: topic.trim() || 'عام',
          status: 'queued',
          progress: null,
        });
      } catch (err: any) {
        errors.push(err?.message || `ملف غير صالح: ${file.name}`);
      }
    }

    if (accepted.length > 0) {
      setQueue((prev) => [...prev, ...accepted]);
    }
    if (errors.length > 0) {
      setBannerError(errors.join(' • '));
    }
  };

  const handleStartQueueUpload = async () => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'error');
    if (pending.length === 0 || isUploadingQueue) return;

    setIsUploadingQueue(true);
    setBannerError(null);
    setBannerSuccess(null);

    let uploadedCount = 0;

    for (const item of pending) {
      const controller = new AbortController();
      queueAbortMapRef.current.set(item.queueId, controller);

      setQueue((prev) =>
        prev.map((q) =>
          q.queueId === item.queueId
            ? { ...q, status: 'uploading', error: undefined }
            : q
        )
      );

      try {
        const parsedPage = item.pageNumber.trim() ? Number(item.pageNumber.trim()) : null;
        await educationalFilesService.uploadFile(
          item.file,
          {
            title: item.title.trim() || item.file.name.replace(/\.[^.]+$/, ''),
            subjectName: subjectName.trim() || 'الرياضيات (السادس العلمي)',
            chapterId: selectedChapterId || undefined,
            chapterName: resolvedChapterName || undefined,
            lessonId: selectedLessonId || undefined,
            lectureName: resolvedLectureName || undefined,
            topic: item.topic.trim() || topic.trim() || 'عام',
            sourceType,
            sourceName: item.sourceName.trim() || sourceName.trim() || 'المصدر الرسمي',
            pageNumber: parsedPage && Number.isInteger(parsedPage) ? parsedPage : null,
            pageRange: defaultPageRange.trim() || undefined,
            visibility,
          },
          {
            signal: controller.signal,
            onProgress: (prog) => {
              setQueue((prev) =>
                prev.map((q) =>
                  q.queueId === item.queueId ? { ...q, progress: prog } : q
                )
              );
            },
          }
        );

        uploadedCount += 1;
        setQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId ? { ...q, status: 'completed' } : q
          )
        );
      } catch (err: any) {
        const isCancelled = err?.name === 'AbortError' || controller.signal.aborted;
        setQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId
              ? {
                  ...q,
                  status: isCancelled ? 'cancelled' : 'error',
                  error: isCancelled ? 'تم إلغاء الرفع.' : err?.message || 'فشل رفع الملف.',
                }
              : q
          )
        );
      } finally {
        queueAbortMapRef.current.delete(item.queueId);
      }
    }

    setIsUploadingQueue(false);
    if (uploadedCount > 0) {
      setBannerSuccess(`تم فحص وتخزين (${uploadedCount}) ملف في Supabase Storage وتوثيقه في قاعدة البيانات بنجاح.`);
      await refreshFilesList();
    }
  };

  const handleCancelQueuedUpload = (queueId: string) => {
    const ctrl = queueAbortMapRef.current.get(queueId);
    if (ctrl) {
      ctrl.abort();
    } else {
      setQueue((prev) => prev.filter((q) => q.queueId !== queueId));
    }
  };

  const handleOpenPreview = async (file: EducationalFileRecord) => {
    setPreviewFile(file);
    setPreviewSigned(null);
    setPreviewError(null);
    setIsPreviewLoading(true);
    try {
      const signed = await educationalFilesService.getSignedUrl(file.id, 'inline');
      setPreviewSigned(signed);
    } catch (err: any) {
      setPreviewError(err?.message || 'تعذر توليد رابط المعاينة المؤقت.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleTemporaryDownload = async (file: EducationalFileRecord) => {
    try {
      const signed = await educationalFilesService.getSignedUrl(file.id, 'attachment');
      const a = document.createElement('a');
      a.href = signed.url;
      a.download = signed.fileName || file.original_filename;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر تنزيل الملف عبر الرابط المؤقت.');
    }
  };

  const triggerReplaceFile = (file: EducationalFileRecord) => {
    setReplaceTarget(file);
    setBannerError(null);
    setBannerSuccess(null);
    if (replaceInputRef.current) {
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  };

  const handleReplaceFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const newFile = e.target.files?.[0];
    const target = replaceTarget;
    if (!newFile || !target) return;

    const controller = new AbortController();
    replaceAbortRef.current = controller;
    setBannerError(null);
    setBannerSuccess(null);

    try {
      await educationalFilesService.uploadFile(
        newFile,
        {
          title: target.title,
          subjectId: target.subject_id || undefined,
          subjectName: target.subject_name,
          chapterId: target.chapter_id || undefined,
          chapterName: target.chapter_name || undefined,
          lessonId: target.lesson_id || undefined,
          lectureName: target.lecture_name || undefined,
          topic: target.topic,
          sourceType: target.source_type,
          sourceName: target.source_name,
          pageNumber: target.page_number,
          pageRange: target.page_range || undefined,
          visibility: target.visibility,
          replaceFileId: target.id,
        },
        {
          signal: controller.signal,
          onProgress: setReplaceProgress,
        }
      );

      setBannerSuccess(`تم استبدال الملف "${target.title}" وتحديث الإصدار في Supabase Storage بنجاح.`);
      await refreshFilesList();
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setBannerError(err?.message || 'تعذر استبدال الملف.');
      }
    } finally {
      replaceAbortRef.current = null;
      setReplaceProgress(null);
      setReplaceTarget(null);
    }
  };

  const openEditModal = (file: EducationalFileRecord) => {
    setEditingFile(file);
    setEditPatch({
      title: file.title,
      subjectName: file.subject_name,
      chapterId: file.chapter_id || '',
      chapterName: file.chapter_name || '',
      lessonId: file.lesson_id || '',
      lectureName: file.lecture_name || '',
      topic: file.topic,
      sourceType: file.source_type,
      sourceName: file.source_name,
      pageNumber: file.page_number ? String(file.page_number) : '',
      pageRange: file.page_range || '',
      visibility: file.visibility,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    setIsSavingEdit(true);
    setBannerError(null);
    try {
      await educationalFilesService.updateFileMetadata(editingFile.id, {
        title: editPatch.title.trim(),
        subjectName: editPatch.subjectName.trim(),
        chapterId: editPatch.chapterId || undefined,
        chapterName: editPatch.chapterName.trim() || undefined,
        lessonId: editPatch.lessonId || undefined,
        lectureName: editPatch.lectureName.trim() || undefined,
        topic: editPatch.topic.trim() || 'عام',
        sourceType: editPatch.sourceType,
        sourceName: editPatch.sourceName.trim(),
        pageNumber: editPatch.pageNumber.trim() ? Number(editPatch.pageNumber.trim()) : null,
        pageRange: editPatch.pageRange.trim() || undefined,
        visibility: editPatch.visibility,
      });
      setEditingFile(null);
      setBannerSuccess('تم تحديث التصنيف وبيانات المصدر بنجاح.');
      await refreshFilesList();
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حفظ التعديلات.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteFile = async (file: EducationalFileRecord) => {
    setDeletingId(file.id);
    setBannerError(null);
    try {
      await educationalFilesService.deleteFile(file.id);
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      setConfirmDeleteId(null);
      setBannerSuccess(`تم حذف الملف "${file.title}" نهائياً من مساحة التخزين وقاعدة البيانات.`);
    } catch (err: any) {
      setBannerError(err?.message || 'تعذر حذف الملف.');
    } finally {
      setDeletingId(null);
    }
  };

  const overallQueuePercent = useMemo(() => {
    if (queue.length === 0) return 0;
    const total = queue.reduce((acc, q) => acc + q.file.size, 0);
    if (total <= 0) return 0;
    const loaded = queue.reduce((acc, q) => {
      if (q.status === 'completed') return acc + q.file.size;
      return acc + (q.progress?.uploadedBytes || 0);
    }, 0);
    return Math.min(100, Math.round((loaded / total) * 100));
  }, [queue]);

  return (
    <div dir="rtl" className="space-y-6 pb-14 font-cairo max-w-6xl mx-auto min-w-0">
      {/* Hidden input for Replace File action */}
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.gif"
        className="hidden"
        onChange={handleReplaceFileSelected}
      />

      {/* Header */}
      <div className="bg-gradient-to-l from-[#4D3C82] via-[#5d4b96] to-[#3B2E66] text-white rounded-3xl p-5 sm:p-7 shadow-xl border border-[#8B85C9]/30 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-[#F0B775] border border-[#F0B775]/30 text-xs font-bold">
            <Cloud className="w-3.5 h-3.5" />
            <span>منظم المنهج والملفات التعليمية</span>
          </div>
          <h1 className="text-xl sm:text-3xl font-black tracking-tight">
            هيكلة المنهج ومستودع الملفات الآمن
          </h1>
          <p className="text-xs sm:text-sm text-white/80 max-w-2xl leading-relaxed">
            نظّم فصول المنهج ومواضيعها ومسائلها المحلولة وبطاقات القوانين، وارفع ملفات PDF (حتى 50MB) وDOCX والصور مباشرةً إلى Supabase Storage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLoadingStatus ? (
            <div className="px-3 py-2 rounded-xl border border-white/20 bg-white/10 text-white text-xs font-bold flex items-center gap-1.5">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جاري التحقق من الحالة...</span>
            </div>
          ) : statusError ? (
            <div className="px-3 py-2 rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-100 text-xs font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <span>تعذر قراءة حالة الميزة</span>
            </div>
          ) : sysStatus?.enabled ? (
            <>
              <div className="px-3 py-2 rounded-xl border bg-emerald-500/20 border-emerald-300/40 text-emerald-100 text-xs font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>الميزة مفعلة</span>
              </div>
              {sysStatus.activeStorageProvider && sysStatus.activeStorageProvider !== 'none' && (
                <div className="px-3 py-2 rounded-xl border bg-white/10 border-[#F0B775]/40 text-[#F0B775] text-xs font-bold flex items-center gap-1.5">
                  <Cloud className="w-4 h-4" />
                  <span>
                    {sysStatus.activeStorageProvider === 'supabase'
                      ? 'Supabase Storage'
                      : 'Cloudflare R2'}
                  </span>
                </div>
              )}
              <div
                className={cn(
                  'px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5',
                  sysStatus.studentPreviewsEnabled
                    ? 'bg-indigo-500/20 border-indigo-300/40 text-indigo-100'
                    : 'bg-white/10 border-white/20 text-white/80'
                )}
              >
                <Lock className="w-4 h-4" />
                <span>
                  {sysStatus.studentPreviewsEnabled ? 'معاينات الطلبة مفعلة' : 'معاينات الطلبة معطلة'}
                </span>
              </div>
            </>
          ) : (
            <div className="px-3 py-2 rounded-xl border bg-amber-500/20 border-amber-300/40 text-amber-100 text-xs font-bold flex items-center gap-1.5">
              <Lock className="w-4 h-4" />
              <span>الميزة معطلة حالياً</span>
            </div>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-[#8B85C9]/25 shadow-xs w-fit">
        <button
          type="button"
          onClick={() => setViewMode('structurer')}
          className={cn(
            'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all',
            viewMode === 'structurer'
              ? 'bg-[#4D3C82] text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50 hover:text-[#4D3C82]'
          )}
        >
          <Layers className="w-4 h-4" />
          <span>هيكلة المنهج والمحتوى</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('files')}
          className={cn(
            'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all',
            viewMode === 'files'
              ? 'bg-[#4D3C82] text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50 hover:text-[#4D3C82]'
          )}
        >
          <FolderKanban className="w-4 h-4" />
          <span>إدارة الملفات الكاملة ({files.length})</span>
        </button>
      </div>

      {/* Status Error State with Retry */}
      {!isLoadingStatus && statusError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-950 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="font-black flex items-center gap-2 text-sm">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>تعذر التحقق من حالة خدمة الملفات التعليمية</span>
            </div>
            <p className="text-rose-800">{statusError}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadStatusAndFiles()}
            className="gap-1.5 text-xs border-rose-300 text-rose-800 hover:bg-rose-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة المحاولة</span>
          </Button>
        </div>
      )}

      {/* Feature Disabled Notice */}
      {!isLoadingStatus && !statusError && sysStatus && !sysStatus.enabled && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="font-black flex items-center gap-2 text-sm">
              <Lock className="w-4 h-4 text-amber-700 shrink-0" />
              <span>ميزة الملفات التعليمية معطلة حالياً</span>
            </div>
            <p className="text-amber-900">
              تم إيقاف عمليات رفع واستعراض وإدارة الملفات التعليمية على الخادم في الوقت الحالي.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadStatusAndFiles()}
            className="gap-1.5 text-xs border-amber-300 text-amber-900 hover:bg-amber-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة التحقق</span>
          </Button>
        </div>
      )}

      {/* Safe Policy Summary when enabled=true (no infrastructure health claims) */}
      {!isLoadingStatus && !statusError && sysStatus && sysStatus.enabled && (
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-800 text-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <span className="block text-[11px] font-bold text-slate-500">حالة الميزة</span>
            <span className="font-black text-slate-900">مفعلة</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-slate-500">معاينات الطلبة</span>
            <span className="font-black text-slate-900">
              {sysStatus.studentPreviewsEnabled ? 'مفعلة' : 'معطلة'}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-slate-500">الصيغ المسموحة</span>
            <span className="font-mono font-bold text-slate-900">
              {sysStatus.allowedExtensions.length > 0
                ? sysStatus.allowedExtensions.map((ext) => ext.toUpperCase()).join(' ، ')
                : 'غير محددة'}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-slate-500">الحدود القصوى للأحجام</span>
            <span className="font-bold text-slate-900">
              PDF: {formatSafeLimit(sysStatus.limits.pdfMaxBytes)} • DOCX:{' '}
              {formatSafeLimit(sysStatus.limits.docxMaxBytes)} • الصور:{' '}
              {formatSafeLimit(sysStatus.limits.imageMaxBytes)}
            </span>
          </div>
        </div>
      )}

      {bannerError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs sm:text-sm font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError(null)} className="text-xs underline shrink-0">
            إغلاق
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs sm:text-sm font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
          <button type="button" onClick={() => setBannerSuccess(null)} className="text-xs underline shrink-0">
            إغلاق
          </button>
        </div>
      )}

      {/* Replacement Live Progress */}
      {replaceProgress && (
        <UploadProgressCard
          fileName={`استبدال: ${replaceProgress.fileName}`}
          uploadedBytes={replaceProgress.uploadedBytes}
          totalBytes={replaceProgress.totalBytes}
          percent={replaceProgress.percent}
          speedBytesPerSec={replaceProgress.speedBytesPerSec}
          etaSeconds={replaceProgress.etaSeconds}
          currentChunk={replaceProgress.currentChunk}
          totalChunks={replaceProgress.totalChunks}
          stageText={replaceProgress.stageLabel}
          stageTone={replaceProgress.phase === 'completed' ? 'completed' : replaceProgress.phase === 'verifying_r2' ? 'analyzing' : 'uploading'}
          onCancel={() => replaceAbortRef.current?.abort()}
        />
      )}

      {viewMode === 'structurer' && (
        <CurriculumStructurerWorkspace
          files={files}
          onRefreshFiles={() => refreshFilesList()}
          onPreviewFile={(file) => void handleOpenPreview(file)}
          onDownloadFile={(file) => void handleTemporaryDownload(file)}
          onDeleteFile={async (fileId) => {
            const target = files.find((f) => f.id === fileId);
            if (target) {
              await handleDeleteFile(target);
            } else {
              await educationalFilesService.deleteFile(fileId);
              await refreshFilesList();
            }
          }}
          activeStorageProvider={sysStatus?.activeStorageProvider}
        />
      )}

      {/* Multi-file Upload & Classification Panel */}
      {viewMode === 'files' && (
      <>
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Upload className="w-5 h-5 text-primary-600" />
              <h2 className="font-black text-base sm:text-lg text-slate-900">
                رفع ملفات تعليمية جديدة وتصنيفها
              </h2>
            </div>
            <span className="text-[11px] font-bold text-slate-500">
              {sysStatus?.enabled
                ? `الحدود: PDF (${formatSafeLimit(sysStatus.limits.pdfMaxBytes)}) • DOCX (${formatSafeLimit(sysStatus.limits.docxMaxBytes)}) • صور (${formatSafeLimit(sysStatus.limits.imageMaxBytes)})`
                : 'بانتظار تفعيل خدمة الملفات التعليمية'}
            </span>
          </div>

          {/* Classification Grid: Subject, Chapter, Lecture, Topic */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">المادة الدراسية</label>
              <select
                value={SUBJECT_OPTIONS.includes(subjectName) ? subjectName : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') setSubjectName(e.target.value);
                }}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
              >
                {SUBJECT_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
                <option value="__custom__">مادة مخصصة...</option>
              </select>
              {!SUBJECT_OPTIONS.includes(subjectName) && (
                <Input
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="اكتب اسم المادة..."
                  className="mt-1.5 text-xs"
                />
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">الفصل</label>
              <select
                value={selectedChapterId}
                onChange={(e) => {
                  setSelectedChapterId(e.target.value);
                  setCustomChapterName('');
                }}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
              >
                <option value="">فصل مخصص / غير محدد</option>
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>{ch.title}</option>
                ))}
              </select>
              {!selectedChapterId && (
                <Input
                  value={customChapterName}
                  onChange={(e) => setCustomChapterName(e.target.value)}
                  placeholder="اسم الفصل (مثلاً: الفصل الأول)"
                  className="mt-1.5 text-xs"
                />
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">المحاضرة / الدرس</label>
              <select
                value={selectedLessonId}
                onChange={(e) => {
                  setSelectedLessonId(e.target.value);
                  setCustomLectureName('');
                }}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
              >
                <option value="">محاضرة مخصصة / عامة</option>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </select>
              {!selectedLessonId && (
                <Input
                  value={customLectureName}
                  onChange={(e) => setCustomLectureName(e.target.value)}
                  placeholder="اسم المحاضرة (مثلاً: المحاضرة 3)"
                  className="mt-1.5 text-xs"
                />
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">الموضوع</label>
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="مثلاً: مبرهنة ديموافر"
                className="text-xs min-h-[40px]"
              />
            </div>
          </div>

          {/* Provenance & Page Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
            <div>
              <label className="block font-bold text-slate-700 mb-1">نوع المصدر</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as EducationalSourceType)}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-bold"
              >
                {Object.entries(SOURCE_TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">اسم المصدر / المرجع</label>
              <Input
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="مثال: كتاب الرياضيات الرسمي - طبعة 2026"
                className="text-xs min-h-[40px] bg-white"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">رقم الصفحة</label>
              <Input
                type="number"
                min={1}
                max={10000}
                value={defaultPageNumber}
                onChange={(e) => setDefaultPageNumber(e.target.value)}
                placeholder="مثلاً: 24"
                className="text-xs min-h-[40px] bg-white"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">نطاق الصفحات / الظهور</label>
              <div className="flex items-center gap-1.5">
                <Input
                  value={defaultPageRange}
                  onChange={(e) => setDefaultPageRange(e.target.value)}
                  placeholder="24-30"
                  className="text-xs min-h-[40px] bg-white w-20"
                />
                <select
                  aria-label="مستوى ظهور الملف"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as EducationalFileVisibility)}
                  className="flex-1 p-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                >
                  <option value="published">منشور</option>
                  <option value="private">خاص</option>
                </select>
              </div>
            </div>
          </div>

          {/* Multi-file Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleAddFilesToQueue(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-all',
              isDragging
                ? 'border-primary-500 bg-primary-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-primary-400 hover:bg-slate-50'
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.gif"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void handleAddFilesToQueue(e.target.files);
                  e.currentTarget.value = '';
                }
              }}
            />
            <Upload className="w-8 h-8 mx-auto text-primary-600 mb-2" />
            <p className="font-black text-sm text-slate-800">
              اسحب وأفلت عدة ملفات هنا أو اضغط لاختيار الملفات
            </p>
            <p className="text-xs text-slate-500 mt-1">
              يتم فحص ترويسة الملفات وبصمة SHA-256 قبل الرفع المباشر إلى Supabase Storage والتوثيق في قاعدة البيانات
            </p>
          </div>

          {/* Upload Queue */}
          {queue.length > 0 && (
            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-black text-slate-800">
                  قائمة الرفع ({queue.length} ملف) • التقدم الكلي: {overallQueuePercent}%
                </div>
                <div className="flex items-center gap-2">
                  {!isUploadingQueue && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setQueue([])}
                      className="text-xs"
                    >
                      تفريغ القائمة
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      !sysStatus?.enabled ||
                      isUploadingQueue ||
                      queue.every((q) => q.status === 'completed')
                    }
                    onClick={handleStartQueueUpload}
                    className="gap-1.5 text-xs bg-primary-600 hover:bg-primary-700 text-white"
                  >
                    {isUploadingQueue ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Cloud className="w-4 h-4" />
                    )}
                    <span>{isUploadingQueue ? 'جاري الرفع...' : 'بدء رفع الملفات إلى المكتبة'}</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {queue.map((item, idx) => (
                  <div key={item.queueId} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                    {item.status === 'uploading' && item.progress ? (
                      <UploadProgressCard
                        fileName={item.file.name}
                        uploadedBytes={item.progress.uploadedBytes}
                        totalBytes={item.progress.totalBytes}
                        percent={item.progress.percent}
                        speedBytesPerSec={item.progress.speedBytesPerSec}
                        etaSeconds={item.progress.etaSeconds}
                        currentChunk={item.progress.currentChunk}
                        totalChunks={item.progress.totalChunks}
                        fileIndex={idx}
                        totalFiles={queue.length}
                        stageText={item.progress.stageLabel}
                        stageTone={item.progress.phase === 'verifying_r2' ? 'analyzing' : 'uploading'}
                        onCancel={() => handleCancelQueuedUpload(item.queueId)}
                      />
                    ) : (
                      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold shrink-0">
                            {formatFileSizeAr(item.file.size)}
                          </span>
                          <Input
                            value={item.title}
                            disabled={item.status === 'completed'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQueue((prev) =>
                                prev.map((q) => (q.queueId === item.queueId ? { ...q, title: val } : q))
                              );
                            }}
                            placeholder="عنوان الملف"
                            className="text-xs min-h-[36px]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={item.sourceName}
                            disabled={item.status === 'completed'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQueue((prev) =>
                                prev.map((q) => (q.queueId === item.queueId ? { ...q, sourceName: val } : q))
                              );
                            }}
                            placeholder="المصدر"
                            className="text-xs min-h-[36px] w-40"
                          />
                          <Input
                            type="number"
                            value={item.pageNumber}
                            disabled={item.status === 'completed'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQueue((prev) =>
                                prev.map((q) => (q.queueId === item.queueId ? { ...q, pageNumber: val } : q))
                              );
                            }}
                            placeholder="الصفحة"
                            className="text-xs min-h-[36px] w-24"
                          />
                          {item.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              تم الحفظ
                            </span>
                          ) : item.status === 'error' ? (
                            <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                              {item.error}
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold text-slate-500">في الانتظار</span>
                          )}
                          {!isUploadingQueue && (
                            <button
                              type="button"
                              onClick={() => handleCancelQueuedUpload(item.queueId)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              aria-label="إزالة من القائمة"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filter & Files Library */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="w-5 h-5 text-indigo-600" />
              <h2 className="font-black text-base sm:text-lg text-slate-900">
                مكتبة الملفات المسجلة ({files.length})
              </h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLoadingStatus || isLoadingFiles}
              onClick={() =>
                void (sysStatus?.enabled ? refreshFilesList() : loadStatusAndFiles())
              }
              className="gap-1.5 text-xs"
            >
              <RefreshCw
                className={cn('w-3.5 h-3.5', (isLoadingStatus || isLoadingFiles) && 'animate-spin')}
              />
              <span>{sysStatus?.enabled ? 'تحديث القائمة' : 'إعادة التحقق'}</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالعنوان، اسم الملف، المصدر، الموضوع..."
                className="pr-9 text-xs min-h-[40px]"
              />
            </div>

            <select
              aria-label="تصفية حسب نوع الملف"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value as any)}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
            >
              <option value="all">جميع الصيغ (PDF / DOCX / صور)</option>
              <option value="pdf">ملفات PDF فقط</option>
              <option value="docx">مستندات Word (.docx)</option>
              <option value="image">الصور التعليمية</option>
            </select>

            <select
              aria-label="تصفية حسب الفصل"
              value={filterChapterId}
              onChange={(e) => setFilterChapterId(e.target.value)}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
            >
              <option value="all">جميع الفصول</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.title}</option>
              ))}
            </select>

            <select
              aria-label="تصفية حسب الظهور"
              value={filterVisibility}
              onChange={(e) => setFilterVisibility(e.target.value as any)}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
            >
              <option value="all">كل حالات النشر</option>
              <option value="published">منشور للطلبة</option>
              <option value="private">خاص بالإدارة والمدرس</option>
              <option value="archived">مؤرشف</option>
            </select>
          </div>

          {isLoadingStatus || isLoadingFiles ? (
            <div className="py-12 flex flex-col items-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
              <span className="text-xs font-bold">جاري تحميل بيانات الملفات التعليمية...</span>
            </div>
          ) : statusError ? (
            <div className="py-12 text-center border-2 border-dashed border-rose-200 rounded-2xl text-rose-700 space-y-2">
              <AlertTriangle className="w-10 h-10 mx-auto text-rose-400" />
              <p className="font-bold text-sm">تعذر التحقق من حالة خدمة الملفات التعليمية</p>
              <p className="text-xs text-rose-600">استخدم زر إعادة المحاولة لإعادة الاتصال بالخادم.</p>
            </div>
          ) : sysStatus && !sysStatus.enabled ? (
            <div className="py-12 text-center border-2 border-dashed border-amber-200 rounded-2xl text-amber-800 space-y-2">
              <Lock className="w-10 h-10 mx-auto text-amber-400" />
              <p className="font-bold text-sm">ميزة الملفات التعليمية معطلة حالياً</p>
              <p className="text-xs text-amber-700">لا تتوفر قائمة الملفات حتى يتم تفعيل الميزة على الخادم.</p>
            </div>
          ) : files.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl text-slate-500 space-y-2">
              <BookOpen className="w-10 h-10 mx-auto text-slate-300" />
              <p className="font-bold text-sm text-slate-700">لا توجد ملفات مطابقة حالياً</p>
              <p className="text-xs">ابدأ برفع ملفات PDF أو DOCX أو صور من النموذج أعلاه.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {files.map((file) => (
                <div
                  key={file.id}
                  className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-primary-300 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={cn(
                        'w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border',
                        file.file_category === 'pdf'
                          ? 'bg-rose-50 text-rose-600 border-rose-200'
                          : file.file_category === 'docx'
                          ? 'bg-blue-50 text-blue-600 border-blue-200'
                          : 'bg-emerald-50 text-emerald-600 border-emerald-200'
                      )}
                    >
                      {file.file_category === 'image' ? (
                        <ImageIcon className="w-5 h-5" />
                      ) : (
                        <FileText className="w-5 h-5" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-black text-sm text-slate-900 truncate max-w-md">
                          {file.title}
                        </h3>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                          {file.file_extension.toUpperCase()} • {formatFileSizeAr(file.size_bytes)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                          v{file.version}
                        </span>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-md text-[10px] font-bold',
                            file.visibility === 'published'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          )}
                        >
                          {file.visibility === 'published' ? 'منشور' : file.visibility === 'private' ? 'خاص' : 'مؤرشف'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-bold text-slate-800">{file.subject_name}</span>
                        {file.chapter_name && <span>• {file.chapter_name}</span>}
                        {file.lecture_name && <span>• {file.lecture_name}</span>}
                        <span>• الموضوع: {file.topic}</span>
                      </p>

                      <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>
                          الملف الأصلي: <strong className="text-slate-700">{file.original_filename}</strong>
                        </span>
                        <span>
                          المصدر: <strong className="text-slate-700">{file.source_name}</strong>
                        </span>
                        {file.page_number && (
                          <span>
                            الصفحة: <strong className="text-slate-700">صـ {file.page_number}</strong>
                          </span>
                        )}
                        {file.page_range && <span>({file.page_range})</span>}
                        <span className="font-mono text-[10px] text-slate-400">
                          SHA-256: {file.checksum_sha256.slice(0, 12)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleOpenPreview(file)}
                      className="text-xs gap-1 min-h-[38px]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleTemporaryDownload(file)}
                      className="text-xs gap-1 min-h-[38px]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تحميل</span>
                    </Button>

                    {file.canEdit && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEditModal(file)}
                          className="text-xs gap-1 min-h-[38px]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => triggerReplaceFile(file)}
                          className="text-xs gap-1 min-h-[38px] text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>استبدال</span>
                        </Button>
                      </>
                    )}

                    {file.canDelete && (
                      confirmDeleteId === file.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-xl p-1">
                          <button
                            type="button"
                            disabled={deletingId === file.id}
                            onClick={() => void handleDeleteFile(file)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700"
                          >
                            {deletingId === file.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] font-bold text-slate-600"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmDeleteId(file.id)}
                          className="text-xs gap-1 min-h-[38px] text-rose-700 border-rose-200 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </Button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      </>
      )}

      {/* Edit Metadata Modal */}
      {editingFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-4 font-cairo"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-base text-slate-900">
                تعديل تصنيف ومصدر الملف
              </h3>
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">عنوان الملف</label>
                <Input
                  value={editPatch.title}
                  onChange={(e) => setEditPatch((p) => ({ ...p, title: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">المادة</label>
                <Input
                  value={editPatch.subjectName}
                  onChange={(e) => setEditPatch((p) => ({ ...p, subjectName: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">الفصل</label>
                <Input
                  value={editPatch.chapterName}
                  onChange={(e) => setEditPatch((p) => ({ ...p, chapterName: e.target.value }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">المحاضرة</label>
                <Input
                  value={editPatch.lectureName}
                  onChange={(e) => setEditPatch((p) => ({ ...p, lectureName: e.target.value }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">الموضوع</label>
                <Input
                  value={editPatch.topic}
                  onChange={(e) => setEditPatch((p) => ({ ...p, topic: e.target.value }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">نوع المصدر</label>
                <select
                  value={editPatch.sourceType}
                  onChange={(e) =>
                    setEditPatch((p) => ({ ...p, sourceType: e.target.value as EducationalSourceType }))
                  }
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                >
                  {Object.entries(SOURCE_TYPE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">اسم المصدر</label>
                <Input
                  value={editPatch.sourceName}
                  onChange={(e) => setEditPatch((p) => ({ ...p, sourceName: e.target.value }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">رقم الصفحة</label>
                <Input
                  type="number"
                  min={1}
                  max={10000}
                  value={editPatch.pageNumber}
                  onChange={(e) => setEditPatch((p) => ({ ...p, pageNumber: e.target.value }))}
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">مستوى الظهور</label>
                <select
                  value={editPatch.visibility}
                  onChange={(e) =>
                    setEditPatch((p) => ({ ...p, visibility: e.target.value as EducationalFileVisibility }))
                  }
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                >
                  <option value="published">منشور للطلبة</option>
                  <option value="private">خاص بالمدرس والإدارة</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingFile(null)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={isSavingEdit} className="gap-1.5">
                {isSavingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ التعديلات</span>
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Secure Temporary Signed URL Preview Modal */}
      <EducationalFilePreviewModal
        file={previewFile}
        signedData={previewSigned}
        isLoading={isPreviewLoading}
        error={previewError}
        onClose={() => {
          setPreviewFile(null);
          setPreviewSigned(null);
          setPreviewError(null);
        }}
        onDownloadTemporary={handleTemporaryDownload}
      />
    </div>
  );
}
