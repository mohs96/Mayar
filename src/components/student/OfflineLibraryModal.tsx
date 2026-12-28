import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../../lib/api';
import {
  deleteOfflineChapterPack,
  formatBytesArabic,
  listOfflineChapterPacks,
  saveChapterPackOffline,
} from '../../lib/offlineCurriculumStore';
import {
  flushOfflineSyncQueue,
  getPendingSyncCount,
} from '../../lib/offlineSyncQueue';
import { fetchChapterStudySuite } from '../../services/hybridIngestionService';
import type { OfflineChapterPack } from '../../../shared/focusOfflineTypes';

interface OfflineLibraryModalProps {
  open: boolean;
  onClose: () => void;
}

export function OfflineLibraryModal({ open, onClose }: OfflineLibraryModalProps) {
  const [packs, setPacks] = useState<OfflineChapterPack[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [list, pCount] = await Promise.all([
        listOfflineChapterPacks(),
        getPendingSyncCount(),
      ]);
      setPacks(list);
      setPendingCount(pCount);
    } catch {
      setErrorMsg('تعذر قراءة المكتبة الأوفلاين من الجهاز.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void loadAll();
  }, [open]);

  if (!open) return null;

  const totalBytes = packs.reduce((sum, p) => sum + (p.approxBytes || 0), 0);

  const handleUpdatePack = async (pack: OfflineChapterPack) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('يرجى الاتصال بالإنترنت لتحديث الفصل المحفوظ.');
      return;
    }
    setUpdatingId(pack.chapterId);
    setErrorMsg(null);
    try {
      const fresh = await fetchChapterStudySuite(pack.chapterId);
      await saveChapterPackOffline({
        chapterId: pack.chapterId,
        textbookId: pack.textbookId,
        chapterTitle: fresh.chapter?.title || pack.chapterTitle,
        payload: fresh,
        cachedAudioScripts: pack.cachedAudioScripts || {},
      });
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر تحديث الفصل.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeletePack = async (chapterId: string) => {
    await deleteOfflineChapterPack(chapterId);
    await loadAll();
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-[#E7E3F3]">
        <div className="sticky top-0 bg-white border-b border-[#F0ECF8] px-5 py-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-[#2D2352] flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[#4D3C82]" />
              مكتبتي الأوفلاين
            </h3>
            <p className="text-[11px] text-[#6B628A] mt-0.5">
              {packs.length} فصل محفوظ • المساحة المستخدمة: {formatBytesArabic(totalBytes)}
              {pendingCount > 0 ? ` • بانتظار المزامنة: ${pendingCount}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-xl hover:bg-[#F3F0FA] text-[#4D3C82]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}

          {pendingCount > 0 && navigator.onLine && (
            <button
              type="button"
              onClick={async () => {
                await flushOfflineSyncQueue(() => getAuthHeaders());
                await loadAll();
              }}
              className="w-full py-2.5 rounded-xl bg-[#EFEBF9] text-[#4D3C82] text-xs font-bold flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              مزامنة {pendingCount} تحديث الآن
            </button>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-[#4D3C82] text-sm font-bold">
              <Loader2 className="w-5 h-5 animate-spin" />
              جارٍ قراءة الفصول المحفوظة...
            </div>
          ) : packs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D8D2EB] bg-[#FAF9FE] p-8 text-center space-y-2">
              <Download className="w-8 h-8 mx-auto text-[#8B85C9]" />
              <p className="text-sm font-bold text-[#2D2352]">لا توجد فصول محفوظة للأوفلاين بعد</p>
              <p className="text-xs text-[#6B628A]">
                افتح أي فصل واضغط «حفظ الفصل للأوفلاين» للدراسة والحل والبطاقات بدون إنترنت.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {packs.map((pack) => {
                const audioCount = Object.keys(pack.cachedAudioScripts || {}).length;
                const savedDate = new Date(pack.savedAtIso).toLocaleDateString('ar-IQ');
                const href = `/curriculum/textbooks/${encodeURIComponent(pack.textbookId)}?chapter=${encodeURIComponent(pack.chapterId)}`;
                return (
                  <div
                    key={pack.chapterId}
                    className="rounded-2xl border border-[#E7E3F3] bg-[#FAF9FE] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <h4 className="text-sm font-black text-[#2D2352] truncate">
                        {pack.chapterTitle}
                      </h4>
                      <div className="text-[11px] text-[#6B628A]">
                        حجم الحزمة: {formatBytesArabic(pack.approxBytes)} • آخر تحديث: {savedDate}
                        {audioCount > 0 ? ` • ${audioCount} شرح صوتي محفوظ` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to={href}
                        onClick={onClose}
                        className="px-3.5 py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold flex items-center gap-1"
                      >
                        فتح
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </Link>
                      <button
                        type="button"
                        disabled={updatingId === pack.chapterId}
                        onClick={() => void handleUpdatePack(pack)}
                        title="تحديث المحتوى"
                        className="p-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA] disabled:opacity-50"
                      >
                        {updatingId === pack.chapterId ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePack(pack.chapterId)}
                        title="حذف من الجهاز"
                        className="p-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
