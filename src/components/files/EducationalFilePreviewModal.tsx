import React, { useEffect, useState } from 'react';
import { Clock, Download, FileText, Image as ImageIcon, Lock, ShieldCheck, X } from 'lucide-react';
import { Button } from '../ui/Button';
import type { EducationalFileRecord, EducationalSignedUrlResponse } from '../../types/educationalFiles';
import { formatFileSizeAr } from '../../services/chunkedUploadService';

interface EducationalFilePreviewModalProps {
  file: EducationalFileRecord | null;
  signedData: EducationalSignedUrlResponse | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
  onDownloadTemporary: (file: EducationalFileRecord) => void;
}

export function EducationalFilePreviewModal({
  file,
  signedData,
  isLoading,
  error,
  onClose,
  onDownloadTemporary,
}: EducationalFilePreviewModalProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    if (!signedData?.expiresAt) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(signedData.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [signedData?.expiresAt]);

  if (!file) return null;

  const isSafeHttpsUrl =
    Boolean(signedData?.url) &&
    (signedData!.url.startsWith('https://') || signedData!.url.startsWith('http://'));

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const countdownText = `${mins}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden font-cairo">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                <Lock className="w-3 h-3" />
                رابط مؤقت آمن (R2)
              </span>
              {signedData && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold tabular-nums">
                  <Clock className="w-3 h-3" />
                  ينتهي خلال {countdownText}
                </span>
              )}
              <span className="text-[11px] font-bold text-slate-500">
                {file.file_category.toUpperCase()} • {formatFileSizeAr(file.size_bytes)}
              </span>
            </div>
            <h3 className="font-black text-base sm:text-lg text-slate-900 truncate">
              {file.title}
            </h3>
            <p className="text-xs text-slate-600 truncate">
              الملف: <span className="font-bold">{file.original_filename}</span> • المصدر:{' '}
              <span className="font-bold">{file.source_name}</span>
              {file.page_number ? ` • صفحة ${file.page_number}` : ''}
              {file.page_range ? ` (${file.page_range})` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onDownloadTemporary(file)}
              className="gap-1.5 text-xs min-h-[40px]"
            >
              <Download className="w-4 h-4" />
              <span>تحميل مؤقت</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق المعاينة"
              className="w-10 h-10 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Preview Content */}
        <div className="flex-1 overflow-auto bg-slate-100 p-3 sm:p-5 flex items-center justify-center min-h-[340px]">
          {isLoading ? (
            <div className="text-center space-y-3 py-12">
              <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                جاري توليد رابط وصول مؤقت ومشفر من Cloudflare R2...
              </p>
            </div>
          ) : error ? (
            <div className="max-w-md bg-rose-50 border border-rose-200 rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-bold text-rose-900">{error}</p>
            </div>
          ) : isSafeHttpsUrl && file.file_category === 'image' ? (
            <div className="bg-white p-2 rounded-2xl shadow-sm border border-slate-200 max-h-[70vh] overflow-auto">
              <img
                src={signedData!.url}
                alt={file.title}
                className="max-w-full max-h-[66vh] object-contain rounded-xl mx-auto"
              />
            </div>
          ) : isSafeHttpsUrl && file.file_category === 'pdf' ? (
            <iframe
              src={signedData!.url}
              title={file.title}
              className="w-full h-[68vh] rounded-2xl border border-slate-200 bg-white shadow-sm"
            />
          ) : (
            <div className="max-w-lg bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                {file.file_category === 'image' ? (
                  <ImageIcon className="w-7 h-7" />
                ) : (
                  <FileText className="w-7 h-7" />
                )}
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-base text-slate-900">
                  ملف {file.file_extension.toUpperCase()} جاهز للتحميل الآمن
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  مستندات Word (.docx) تُحمّل مباشرة باستخدام رابط مؤقت محمي من Cloudflare R2 ولا تُعرض داخل المتصفح مباشرة حفاظاً على التنسيق والأمان.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => onDownloadTemporary(file)}
                className="gap-2 text-xs min-h-[44px]"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل المستند الآن عبر الرابط المؤقت</span>
              </Button>
            </div>
          )}
        </div>

        {/* Footer Provenance */}
        <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>بصمة التحقق (SHA-256):</span>
            <code className="font-mono text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
              {file.checksum_sha256.slice(0, 16)}...
            </code>
          </div>
          <span>
            التصنيف: {file.subject_name}
            {file.chapter_name ? ` • ${file.chapter_name}` : ''}
            {file.lecture_name ? ` • ${file.lecture_name}` : ''}
            {file.topic ? ` • ${file.topic}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
