import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/api';
import {
  flushOfflineSyncQueue,
  getPendingSyncCount,
  onOfflineSyncChanged,
} from '../../lib/offlineSyncQueue';
import {
  subscribePwaInstallState,
  triggerPwaInstall,
} from '../../lib/pwaRegister';

export function OfflineStatusBanner() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [syncedNotice, setSyncedNotice] = useState<number | null>(null);
  const [installState, setInstallState] = useState({
    canInstall: false,
    isStandalone: false,
    isIOS: false,
  });
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    void getPendingSyncCount().then(setPendingCount);

    const unsubSync = onOfflineSyncChanged(({ pendingCount: p, syncedCount }) => {
      setPendingCount(p);
      if (syncedCount > 0) {
        setSyncedNotice(syncedCount);
        window.setTimeout(() => setSyncedNotice(null), 5000);
      }
    });

    const unsubInstall = subscribePwaInstallState(setInstallState);

    const handleOnline = () => {
      setIsOnline(true);
      void flushOfflineSyncQueue(() => getAuthHeaders());
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Flush any leftover events on boot when online
    if (navigator.onLine) {
      void flushOfflineSyncQueue(() => getAuthHeaders());
    }

    return () => {
      unsubSync();
      unsubInstall();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const showInstallPill =
    !installState.isStandalone && (installState.canInstall || installState.isIOS);

  if (isOnline && pendingCount === 0 && !syncedNotice && !showInstallPill) {
    return null;
  }

  return (
    <div dir="rtl" className="mb-3 space-y-2">
      {!isOnline && (
        <div className="rounded-2xl bg-[#FEF5E8] border border-[#F0B775] px-4 py-2.5 text-xs font-bold text-[#8A5012] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            أنت الآن في وضع الأوفلاين — الفصول المحفوظة متاحة للدراسة وتُزامَن نتائجك تلقائياً عند عودة الإنترنت.
          </span>
          {pendingCount > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#F0B775]/70 text-[11px]">
              بانتظار المزامنة: {pendingCount}
            </span>
          )}
        </div>
      )}

      {isOnline && syncedNotice && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>تمت مزامنة {syncedNotice} من تقدّمك الذي أنجزته بدون إنترنت بنجاح!</span>
        </div>
      )}

      {isOnline && pendingCount > 0 && !syncedNotice && (
        <div className="rounded-2xl bg-[#EFEBF9] border border-[#D8D0EF] px-4 py-2 text-xs font-bold text-[#4D3C82] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            جارٍ مزامنة {pendingCount} تحديث من جلساتك الأوفلاين...
          </span>
          <button
            type="button"
            onClick={() => void flushOfflineSyncQueue(() => getAuthHeaders())}
            className="text-[11px] underline"
          >
            مزامنة الآن
          </button>
        </div>
      )}

      {showInstallPill && isOnline && (
        <div className="rounded-2xl bg-white border border-[#DCD6F0] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <span className="text-xs font-bold text-[#2D2352]">
            ثبّت «مِعيار» على جهازك للوصول السريع والدراسة بدون إنترنت
          </span>
          {installState.canInstall ? (
            <button
              type="button"
              onClick={() => void triggerPwaInstall()}
              className="px-3.5 py-1.5 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-[#F0B775]" />
              تثبيت مِعيار كتطبيق
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="px-3.5 py-1.5 rounded-xl bg-[#F3F0FA] hover:bg-[#E7E1F6] border border-[#D8D2EB] text-[#4D3C82] text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              تثبيت على آيفون / آيباد
            </button>
          )}
        </div>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-3 shadow-2xl border border-[#E7E3F3]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-[#2D2352]">تثبيت مِعيار على iOS Safari</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 rounded-lg hover:bg-[#F3F0FA]"
              >
                <X className="w-4 h-4 text-[#4D3C82]" />
              </button>
            </div>
            <ol className="list-decimal pr-5 text-xs text-[#4A4166] space-y-1.5 leading-relaxed">
              <li>اضغط على زر <strong>المشاركة (Share)</strong> أسفل المتصفح.</li>
              <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
              <li>افتح مِعيار من أيقونته مباشرة كأي تطبيق.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-xl bg-[#4D3C82] text-white text-xs font-bold"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
