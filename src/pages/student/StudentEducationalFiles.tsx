import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Lock,
  Search,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { EducationalFilePreviewModal } from '../../components/files/EducationalFilePreviewModal';
import { educationalFilesService } from '../../services/educationalFilesService';
import { formatFileSizeAr } from '../../services/chunkedUploadService';
import type {
  EducationalFileCategory,
  EducationalFileRecord,
  EducationalSignedUrlResponse,
} from '../../types/educationalFiles';
import { useTranslation } from '../../i18n';

export function StudentEducationalFiles() {
  const { language } = useTranslation();
  const isEn = language === 'en';
  const [files, setFiles] = useState<EducationalFileRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [selectedChapter, setSelectedChapter] = useState('all');
  const [selectedLecture, setSelectedLecture] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState<'all' | EducationalFileCategory>('all');

  const [previewFile, setPreviewFile] = useState<EducationalFileRecord | null>(null);
  const [previewSigned, setPreviewSigned] = useState<EducationalSignedUrlResponse | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    void loadFiles();
  }, []);

  async function loadFiles() {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await educationalFilesService.listFiles({ limit: 100 });
      setFiles(res.files);
    } catch (err: any) {
      setErrorMsg(err?.message || (isEn ? 'Failed to load educational files library.' : 'تعذر تحميل مكتبة الملفات التعليمية.'));
    } finally {
      setIsLoading(false);
    }
  }

  const subjects = useMemo(
    () => Array.from(new Set(files.map((f) => f.subject_name).filter(Boolean))),
    [files]
  );

  const chapters = useMemo(
    () =>
      Array.from(
        new Set(
          files
            .filter((f) => selectedSubject === 'all' || f.subject_name === selectedSubject)
            .map((f) => f.chapter_name)
            .filter(Boolean) as string[]
        )
      ),
    [files, selectedSubject]
  );

  const lectures = useMemo(
    () =>
      Array.from(
        new Set(
          files
            .filter(
              (f) =>
                (selectedSubject === 'all' || f.subject_name === selectedSubject) &&
                (selectedChapter === 'all' || f.chapter_name === selectedChapter)
            )
            .map((f) => f.lecture_name)
            .filter(Boolean) as string[]
        )
      ),
    [files, selectedSubject, selectedChapter]
  );

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (selectedSubject !== 'all' && f.subject_name !== selectedSubject) return false;
      if (selectedChapter !== 'all' && f.chapter_name !== selectedChapter) return false;
      if (selectedLecture !== 'all' && f.lecture_name !== selectedLecture) return false;
      if (selectedCategory !== 'all' && f.file_category !== selectedCategory) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.original_filename.toLowerCase().includes(q) ||
        f.source_name.toLowerCase().includes(q) ||
        f.topic.toLowerCase().includes(q) ||
        (f.chapter_name || '').toLowerCase().includes(q) ||
        (f.lecture_name || '').toLowerCase().includes(q)
      );
    });
  }, [files, selectedSubject, selectedChapter, selectedLecture, selectedCategory, searchQuery]);

  const handleOpenPreview = async (file: EducationalFileRecord) => {
    setPreviewFile(file);
    setPreviewSigned(null);
    setPreviewError(null);
    setIsPreviewLoading(true);
    try {
      const signed = await educationalFilesService.getSignedUrl(file.id, 'inline');
      setPreviewSigned(signed);
    } catch (err: any) {
      setPreviewError(err?.message || (isEn ? 'Failed to open temporary file preview.' : 'تعذر فتح الملف مؤقتاً.'));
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
      setErrorMsg(err?.message || (isEn ? 'Failed to download file.' : 'تعذر تنزيل الملف.'));
    }
  };

  return (
    <div className="space-y-6 pb-12 font-cairo min-w-0">
      <div className="rounded-3xl rtl:bg-gradient-to-l ltr:bg-gradient-to-r from-indigo-900 via-primary-900 to-slate-900 text-white p-5 sm:p-7 shadow-xl space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-bold">
          <Lock className="w-3.5 h-3.5" />
          <span>{isEn ? 'Protected Files & Handouts Library' : 'مكتبة الملفات والملازم المحمية'}</span>
        </div>
        <h1 className="text-xl sm:text-3xl font-black">
          {isEn ? 'Educational Files & Resources' : 'الملفات التعليمية والمصادر'}
        </h1>
        <p className="text-xs sm:text-sm text-slate-200 max-w-2xl">
          {isEn
            ? 'Browse educational handouts, documents, and images organized by subject, chapter, lecture, and topic with verified source and page references.'
            : 'تصفح الملفات والملازم والصور التعليمية مصنفة حسب المادة والفصل والمحاضرة والموضوع مع توثيق المصدر ورقم الصفحة.'}
        </p>
      </div>

      {/* Filters */}
      <Card className="border-slate-200">
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search by topic, file name, source...' : 'ابحث بالموضوع، اسم الملف، المصدر...'}
              className="ps-9 min-h-[42px] text-xs"
            />
          </div>

          <select
            aria-label={isEn ? 'Subject' : 'المادة'}
            value={selectedSubject}
            onChange={(e) => {
              setSelectedSubject(e.target.value);
              setSelectedChapter('all');
              setSelectedLecture('all');
            }}
            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
          >
            <option value="all">{isEn ? 'All Subjects' : 'جميع المواد'}</option>
            {subjects.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            aria-label={isEn ? 'Chapter' : 'الفصل'}
            value={selectedChapter}
            onChange={(e) => {
              setSelectedChapter(e.target.value);
              setSelectedLecture('all');
            }}
            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
          >
            <option value="all">{isEn ? 'All Chapters' : 'جميع الفصول'}</option>
            {chapters.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              aria-label={isEn ? 'Lecture' : 'المحاضرة'}
              value={selectedLecture}
              onChange={(e) => setSelectedLecture(e.target.value)}
              className="flex-1 p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
            >
              <option value="all">{isEn ? 'All Lectures' : 'كل المحاضرات'}</option>
              {lectures.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
            <select
              aria-label={isEn ? 'Type' : 'النوع'}
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as any)}
              className="w-24 p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
            >
              <option value="all">{isEn ? 'All' : 'الكل'}</option>
              <option value="pdf">PDF</option>
              <option value="docx">DOCX</option>
              <option value="image">{isEn ? 'Images' : 'صور'}</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {isLoading ? (
        <div className="py-16 flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="w-7 h-7 animate-spin text-primary-600" />
          <span className="text-xs font-bold">{isEn ? 'Loading educational library...' : 'جاري تحميل المكتبة التعليمية...'}</span>
        </div>
      ) : filteredFiles.length === 0 ? (
        <div className="py-14 bg-white rounded-3xl border border-dashed border-slate-300 text-center space-y-2">
          <FolderOpen className="w-10 h-10 mx-auto text-slate-300" />
          <p className="font-bold text-sm text-slate-700">
            {isEn ? 'No published files match your search' : 'لا توجد ملفات منشورة مطابقة للبحث'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredFiles.map((file) => (
            <Card key={file.id} className="border-slate-200 hover:shadow-md transition-shadow flex flex-col justify-between">
              <CardContent className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-primary-50 text-primary-700 text-[11px] font-bold">
                      {file.file_category.toUpperCase()} • {formatFileSizeAr(file.size_bytes)}
                    </span>
                    {file.page_number && (
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">
                        {isEn ? `p. ${file.page_number}` : `صـ ${file.page_number}`}
                      </span>
                    )}
                  </div>

                  <div className="flex items-start gap-2.5">
                    <div className="p-2.5 rounded-xl bg-slate-100 text-slate-700 shrink-0">
                      {file.file_category === 'image' ? (
                        <ImageIcon className="w-5 h-5" />
                      ) : (
                        <FileText className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-black text-sm text-slate-900 line-clamp-2">{file.title}</h3>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">{file.original_filename}</p>
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 text-[11px] space-y-1 text-slate-600">
                    <div>
                      <span className="text-slate-400">{isEn ? 'Category: ' : 'التصنيف: '}</span>
                      <strong className="text-slate-800">
                        {[file.subject_name, file.chapter_name, file.lecture_name, file.topic]
                          .filter(Boolean)
                          .join(' • ')}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400">{isEn ? 'Source: ' : 'المصدر: '}</span>
                      <strong className="text-slate-800">{file.source_name}</strong>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleOpenPreview(file)}
                    className="flex-1 gap-1.5 text-xs min-h-[40px]"
                  >
                    <Eye className="w-4 h-4" />
                    <span>{isEn ? 'Secure Preview' : 'معاينة آمنة'}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleTemporaryDownload(file)}
                    className="gap-1.5 text-xs min-h-[40px]"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isEn ? 'Download' : 'تحميل'}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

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
