import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileUp,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { MathMarkdown } from '../ui/MathMarkdown';
import { curriculumStructurerService } from '../../services/curriculumStructurerService';
import type {
  AiExtractedTopicDraft,
  IraqiMathChapterSeed,
} from '../../lib/curriculum/iraqiMathChapters';

interface AiCurriculumStructurerModalProps {
  isOpen: boolean;
  chapter: IraqiMathChapterSeed;
  onClose: () => void;
  onSaved: (count: number) => void;
}

const MAX_AI_FILE_BYTES = 2.6 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = typeof reader.result === 'string' ? reader.result : '';
      resolve(s);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });
}

export function AiCurriculumStructurerModal({
  isOpen,
  chapter,
  onClose,
  onSaved,
}: AiCurriculumStructurerModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiExtractedTopicDraft[]>([]);

  if (!isOpen) return null;

  const handleFilePick = (file: File | null) => {
    setError(null);
    if (!file) return;
    const lowerName = (file.name || '').toLowerCase();
    if (file.type === 'application/msword' || lowerName.endsWith('.doc')) {
      setError('صيغة Word القديمة (.doc) غير مدعومة؛ يرجى حفظ الملف بصيغة .docx أو .pdf ثم إعادة الرفع.');
      return;
    }
    const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const allowed = ['application/pdf', docxMime, 'image/png', 'image/jpeg', 'image/webp'];
    const isPdfExt = lowerName.endsWith('.pdf');
    const isDocxExt = lowerName.endsWith('.docx');
    if (!allowed.includes(file.type) && !isPdfExt && !isDocxExt) {
      setError('الصيغ المدعومة للتحليل الذكي هي: PDF، Word (.docx)، PNG، JPG، WEBP فقط.');
      return;
    }
    if (file.size > MAX_AI_FILE_BYTES) {
      setError('حجم الملف يتجاوز 2.6 ميجابايت للتحليل الفوري. يرجى اختيار ملف أصغر أو لصق النص.');
      return;
    }
    setAttachedFile(file);
  };

  const handleExtract = async () => {
    setError(null);
    if (!rawText.trim() && !attachedFile) {
      setError('يرجى لصق نص الدرس أو رفع صورة / ملف PDF لصفحة من الملزمة.');
      return;
    }

    setIsExtracting(true);
    try {
      let fileBase64: string | undefined;
      if (attachedFile) {
        fileBase64 = await readFileAsBase64(attachedFile);
      }

      const result = await curriculumStructurerService.aiExtract({
        chapterId: chapter.id,
        rawText: rawText.trim() || undefined,
        fileBase64,
        mimeType: attachedFile?.type,
        fileName: attachedFile?.name,
      });

      setDrafts(result.topics);
    } catch (err: any) {
      setError(err?.message || 'تعذر تنفيذ التفصيل الذكي للمحتوى.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleRemoveDraft = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDraftTitle = (index: number, title: string) => {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, title } : d)));
  };

  const handleUpdateDraftSummary = (index: number, summary: string) => {
    setDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, summary } : d)));
  };

  const handleSaveAll = async () => {
    if (drafts.length === 0) return;
    setError(null);
    setIsSaving(true);
    try {
      let savedCount = 0;
      for (const draft of drafts) {
        if (!draft.title.trim()) continue;
        await curriculumStructurerService.createTopic({
          chapterId: chapter.id,
          title: draft.title.trim(),
          summary: draft.summary.trim(),
          solvedExamples: draft.solvedExamples,
          flashcards: draft.flashcards,
        });
        savedCount += 1;
      }
      setDrafts([]);
      setRawText('');
      setAttachedFile(null);
      onSaved(savedCount);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء حفظ المواضيع المستخرجة.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4 font-cairo"
    >
      <div className="bg-white rounded-3xl shadow-2xl border border-[#8B85C9]/30 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-5 bg-gradient-to-l from-[#4D3C82] via-[#5d4b96] to-[#3B2E66] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#F0B775] text-xs font-bold">
              <Sparkles className="w-4 h-4" />
              <span>محرك التفصيل والتنظيم الذكي</span>
            </div>
            <h2 className="text-lg sm:text-xl font-black">
              تفصيل وتنظيم ذكي — {chapter.shortTitle}
            </h2>
            <p className="text-xs text-white/80">
              الصق نص الدرس أو ارفع صفحة من الملزمة، وسيحوّلها المحرك إلى مواضيع ومسائل محلولة خطوة بخطوة وبطاقات قوانين جاهزة للحفظ.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {drafts.length === 0 ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-black text-[#4D3C82] mb-2">
                  لصق نص الدرس أو الملاحظات الرياضية (اختياري إذا أرفقت ملفاً)
                </label>
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={7}
                  placeholder="مثال: الصيغة القطبية للعدد المركب z = x + yi هي z = r(cos θ + i sin θ) حيث r = sqrt(x^2 + y^2) ... مثال وزاري 2022 دور أول: احسب ..."
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#8B85C9] focus:bg-white leading-relaxed"
                />
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0] || null;
                  handleFilePick(file);
                }}
                className="cursor-pointer rounded-2xl border-2 border-dashed border-[#8B85C9]/50 bg-[#8B85C9]/5 hover:bg-[#8B85C9]/10 transition-colors p-5 flex flex-col sm:flex-row items-center justify-between gap-3"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
                />
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#4D3C82]/10 text-[#4D3C82] flex items-center justify-center shrink-0">
                    <FileUp className="w-5 h-5" />
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black text-slate-900">
                      {attachedFile
                        ? attachedFile.name
                        : 'أرفق ملف PDF / Word (.docx) أو صورة صفحة من الملزمة'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {attachedFile
                        ? `${(attachedFile.size / 1024).toFixed(0)} كيلوبايت — اضغط للاستبدال`
                        : 'يدعم PDF النصي وWord (.docx) مباشرةً (حتى 2.6 ميجابايت)'}
                    </div>
                  </div>
                </div>
                {attachedFile && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAttachedFile(null);
                    }}
                    className="text-xs font-bold text-rose-600 hover:underline px-2 py-1"
                  >
                    إزالة الملف
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 text-sm font-black text-[#4D3C82]">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>تم استخراج {drafts.length} مواضيع جاهزة للمراجعة والحفظ</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrafts([])}
                  className="text-xs font-bold text-slate-500 hover:text-[#4D3C82] underline"
                >
                  تحليل نص أو صفحة جديدة
                </button>
              </div>

              <div className="space-y-4">
                {drafts.map((draft, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-[#8B85C9]/30 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 space-y-2">
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => handleUpdateDraftTitle(idx, e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-black text-[#4D3C82] focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                        />
                        <textarea
                          value={draft.summary}
                          onChange={(e) => handleUpdateDraftSummary(idx, e.target.value)}
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#8B85C9]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraft(idx)}
                        className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 transition-colors"
                        title="حذف هذه المسودة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-2">
                        <div className="font-black text-[#4D3C82] flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-[#F0B775]" />
                          <span>مسائل محلولة ({draft.solvedExamples.length})</span>
                        </div>
                        {draft.solvedExamples.length === 0 ? (
                          <p className="text-slate-400">لا توجد مسائل محلولة مستخرجة.</p>
                        ) : (
                          draft.solvedExamples.slice(0, 3).map((ex, eIdx) => (
                            <div key={eIdx} className="p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                              <div className="font-bold text-slate-800">
                                <MathMarkdown content={ex.question} inline />
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {ex.steps.length} خطوات حل
                                {ex.ministerialYear ? ` • ${ex.ministerialYear}` : ''}
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-2">
                        <div className="font-black text-[#4D3C82] flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#8B85C9]" />
                          <span>بطاقات قوانين ({draft.flashcards.length})</span>
                        </div>
                        {draft.flashcards.length === 0 ? (
                          <p className="text-slate-400">لا توجد بطاقات قوانين مستخرجة.</p>
                        ) : (
                          draft.flashcards.slice(0, 3).map((fc, fIdx) => (
                            <div key={fIdx} className="p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                              <div className="font-bold text-slate-800">{fc.front}</div>
                              <div className="text-[#4D3C82]">
                                <MathMarkdown content={fc.backLatex} inline />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={isExtracting || isSaving}>
            إلغاء
          </Button>
          {drafts.length === 0 ? (
            <Button
              type="button"
              onClick={() => void handleExtract()}
              disabled={isExtracting}
              className="gap-2 bg-[#4D3C82] hover:bg-[#3d2f6a] text-white font-black px-5"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري التحليل والهيكلة...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4 text-[#F0B775]" />
                  <span>بدء التفصيل والتنظيم الذكي</span>
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={isSaving}
              className="gap-2 bg-[#4D3C82] hover:bg-[#3d2f6a] text-white font-black px-6"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الحفظ في المنهج...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#F0B775]" />
                  <span>حفظ الكل في المنهج ({drafts.length})</span>
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
