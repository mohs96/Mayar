import React, { useState, useRef } from 'react';
import { 
  Camera, 
  Upload, 
  Trash2, 
  RotateCw, 
  Eye, 
  ArrowUp, 
  ArrowDown, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Sliders, 
  Sparkles,
  X,
  Maximize2
} from 'lucide-react';
import { Button, cn } from './Button';
import { SubmissionPage } from '../../types';
import { storageService } from '../../services/storageService';

interface SolutionPaperUploaderProps {
  studentId: string;
  questionId: string;
  pages: SubmissionPage[];
  onPagesChange: (pages: SubmissionPage[]) => void;
  disabled?: boolean;
}

export function SolutionPaperUploader({
  studentId,
  questionId,
  pages,
  onPagesChange,
  disabled = false
}: SolutionPaperUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activePreviewPage, setActivePreviewPage] = useState<SubmissionPage | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // Handle file select (from files or camera)
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    setUploadError(null);

    try {
      const newPages: SubmissionPage[] = [...pages];
      
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const pageNumber = newPages.length + 1;
        const pageId = `page_${Date.now()}_${i}`;

        // Read file as data URL to keep original local preview immediately
        const base64Url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        // Upload to storage or fallback
        const uploadRes = await storageService.uploadSubmissionPage(
          studentId,
          `${studentId}_${questionId}`,
          pageNumber,
          file
        );

        newPages.push({
          id: pageId,
          pageNumber,
          originalUrl: uploadRes.url || base64Url,
          storagePath: uploadRes.storagePath,
          rotation: 0,
          filter: 'none',
          uploadedAt: new Date().toISOString()
        });
      }

      onPagesChange(newPages);
    } catch (err: any) {
      console.error('Failed to upload solution page:', err);
      setUploadError('فشل رفع بعض الصفحات. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  // Reorder pages
  const movePage = (index: number, direction: 'up' | 'down') => {
    if (disabled) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= pages.length) return;

    const updated = [...pages];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;

    // Recalculate page numbers
    const renumbered = updated.map((p, i) => ({
      ...p,
      pageNumber: i + 1
    }));

    onPagesChange(renumbered);
  };

  // Delete page
  const deletePage = (index: number) => {
    if (disabled) return;
    const updated = pages.filter((_, i) => i !== index).map((p, i) => ({
      ...p,
      pageNumber: i + 1
    }));
    setConfirmDeleteIdx(null);
    onPagesChange(updated);
  };

  // Rotate page 90 degrees clockwise
  const rotatePage = (index: number) => {
    if (disabled) return;
    const updated = [...pages];
    const currentRotation = updated[index].rotation || 0;
    updated[index] = {
      ...updated[index],
      rotation: (currentRotation + 90) % 360
    };
    onPagesChange(updated);
  };

  // Toggle contrast enhancement
  const toggleContrast = (index: number) => {
    if (disabled) return;
    const updated = [...pages];
    const current = updated[index].filter || 'none';
    updated[index] = {
      ...updated[index],
      filter: current === 'contrast' ? 'none' : 'contrast'
    };
    onPagesChange(updated);
  };

  return (
    <div className="space-y-4">
      {/* Upload Action Bar */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Hidden inputs */}
        <input 
          type="file" 
          ref={fileInputRef} 
          accept="image/*" 
          multiple 
          className="hidden" 
          onChange={handleFileSelect}
          disabled={disabled || isUploading}
        />
        <input 
          type="file" 
          ref={cameraInputRef} 
          accept="image/*" 
          capture="environment" 
          className="hidden" 
          onChange={handleFileSelect}
          disabled={disabled || isUploading}
        />

        <Button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || isUploading}
          className="bg-primary-600 hover:bg-primary-700 text-white font-bold flex items-center gap-2"
        >
          {isUploading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Upload className="w-4 h-4" />
          )}
          📷 رفع ورقة الحل من الجهاز
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={() => cameraInputRef.current?.click()}
          disabled={disabled || isUploading}
          className="border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center gap-2"
        >
          <Camera className="w-4 h-4 text-primary-600" />
          التقاط صورة بالكاميرا
        </Button>

        <span className="text-xs text-slate-500 mr-auto">
          {pages.length > 0 ? `${pages.length} صفحة مرفوعة` : 'لم يتم رفع أوراق حل بعد'}
        </span>
      </div>

      {uploadError && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {uploadError}
        </div>
      )}

      {/* Pages Grid */}
      {pages.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {pages.map((page, idx) => (
            <div 
              key={page.id} 
              className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-sm flex flex-col"
            >
              {/* Header */}
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="flex items-center gap-1">
                  صفحة {page.pageNumber}
                </span>

                {/* Reorder Buttons */}
                {!disabled && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => movePage(idx, 'up')}
                      disabled={idx === 0}
                      title="تحريك لأعلى/للأمام"
                      className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => movePage(idx, 'down')}
                      disabled={idx === pages.length - 1}
                      title="تحريك لأسفل/للخلف"
                      className="p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Image Preview Container */}
              <div 
                className="relative bg-slate-100 aspect-[3/4] flex items-center justify-center overflow-hidden cursor-pointer group"
                onClick={() => setActivePreviewPage(page)}
              >
                <img 
                  src={page.originalUrl} 
                  alt={`ورقة حل صفحة ${page.pageNumber}`}
                  referrerPolicy="no-referrer"
                  className={cn(
                    "max-h-full max-w-full object-contain transition-transform duration-300",
                    page.filter === 'contrast' && "contrast-150 brightness-95 grayscale"
                  )}
                  style={{ transform: `rotate(${page.rotation || 0}deg)` }}
                />
                
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white">
                  <Eye className="w-6 h-6" />
                  <span className="text-xs font-bold">معاينة وتكبير</span>
                </div>
              </div>

              {/* Tools Bar */}
              <div className="p-2 bg-white border-t border-slate-100 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => rotatePage(idx)}
                  disabled={disabled}
                  title="تدوير 90 درجة"
                  className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  تدوير
                </button>

                <button
                  type="button"
                  onClick={() => toggleContrast(idx)}
                  disabled={disabled}
                  title="تحسين تباين خط القلم"
                  className={cn(
                    "flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors",
                    page.filter === 'contrast' ? "bg-amber-100 text-amber-800 font-bold" : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  )}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  وضوح القلم
                </button>

                {!disabled && (
                  confirmDeleteIdx === idx ? (
                    <div className="flex items-center gap-1 mr-auto">
                      <button
                        type="button"
                        onClick={() => deletePage(idx)}
                        className="px-2 py-1 text-[11px] font-bold bg-red-600 text-white rounded hover:bg-red-700"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteIdx(null)}
                        className="px-2 py-1 text-[11px] font-bold bg-slate-100 text-slate-700 rounded hover:bg-slate-200"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteIdx(idx)}
                      title="حذف الصفحة"
                      className="p-1 text-red-500 hover:bg-red-50 rounded transition-colors mr-auto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="border-2 border-dashed border-slate-200 rounded-2xl p-8 text-center bg-slate-50/50">
          <div className="w-12 h-12 bg-primary-50 text-primary-600 rounded-full flex items-center justify-center mx-auto mb-3">
            <Camera className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-slate-800 font-cairo">حل السؤال على ورقتك وصوّر خطواتك</h4>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-md mx-auto">
            في مِعيار، الرياضيات تُحل بالخطوات الحقيقية. حل على ورقة خارجية، التقط صورة واضحة لخطوات الحل ثم ارفعها للتصحيح والتقييم.
          </p>
        </div>
      )}

      {/* Fullscreen Lightbox Modal */}
      {activePreviewPage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-4xl flex items-center justify-between text-white mb-3">
            <h3 className="font-bold font-cairo">
              معاينة الصفحة {activePreviewPage.pageNumber} من {pages.length}
            </h3>
            <button 
              onClick={() => setActivePreviewPage(null)}
              className="p-2 hover:bg-white/20 rounded-full transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="relative max-w-4xl max-h-[80vh] flex items-center justify-center overflow-auto">
            <img 
              src={activePreviewPage.originalUrl} 
              alt="معاينة ورقة الحل"
              referrerPolicy="no-referrer"
              className={cn(
                "max-h-[75vh] max-w-full object-contain rounded-lg shadow-2xl transition-transform duration-300",
                activePreviewPage.filter === 'contrast' && "contrast-150 brightness-95 grayscale"
              )}
              style={{ transform: `rotate(${activePreviewPage.rotation || 0}deg)` }}
            />
          </div>

          <div className="mt-4 flex items-center gap-3">
            <Button
              variant="outline"
              onClick={() => {
                const idx = pages.findIndex(p => p.id === activePreviewPage.id);
                if (idx !== -1) rotatePage(idx);
                setActivePreviewPage(prev => prev ? ({ ...prev, rotation: ((prev.rotation || 0) + 90) % 360 }) : null);
              }}
              className="text-white border-white/30 hover:bg-white/10"
            >
              <RotateCw className="w-4 h-4 ml-1" />
              تدوير الصورة
            </Button>
            <Button
              variant="outline"
              onClick={() => setActivePreviewPage(null)}
              className="text-white border-white/30 hover:bg-white/10"
            >
              إغلاق
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
