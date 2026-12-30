import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CheckCircle2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FOCUS_PRESETS, useFocusMode } from '../../context/FocusModeContext';
import type { FocusPresetId } from '../../../shared/focusOfflineTypes';

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

const PRESET_ORDER: FocusPresetId[] = ['sprint_15', 'pomodoro_25', 'deep_45'];

export function FocusTimerDock() {
  const location = useLocation();
  const {
    isZenMode,
    toggleZenMode,
    isMuted,
    toggleMute,
    timer,
    completionToast,
    dismissToast,
    selectPreset,
    startTimer,
    pauseTimer,
    resetTimer,
  } = useFocusMode();

  const [expanded, setExpanded] = useState(false);
  const [hasActiveMinisterialExam, setHasActiveMinisterialExam] = useState(false);

  // Detect active ministerial exam so timers never visually or mentally conflict
  useEffect(() => {
    const check = () => {
      if (!location.pathname.includes('ministerial-exam')) {
        setHasActiveMinisterialExam(false);
        return;
      }
      try {
        setHasActiveMinisterialExam(
          Boolean(localStorage.getItem('miyar_active_ministerial_exam_v1'))
        );
      } catch {
        setHasActiveMinisterialExam(false);
      }
    };
    check();
    const id = window.setInterval(check, 2000);
    return () => window.clearInterval(id);
  }, [location.pathname]);

  // Hide completely during active full-screen exam players or active ministerial exam countdown
  const isFocusedPlayerRoute = /^\/student\/(exam\/[^/]+|assignment\/[^/]+\/play)/.test(
    location.pathname
  );
  if (isFocusedPlayerRoute || hasActiveMinisterialExam) {
    return null;
  }

  const isRunning = timer.status === 'running' || timer.status === 'break';
  const progressPct =
    timer.totalSeconds > 0
      ? Math.min(100, Math.max(0, ((timer.totalSeconds - timer.remainingSeconds) / timer.totalSeconds) * 100))
      : 0;

  return (
    <>
      {/* Zen Mode Top Slim Exit Pill */}
      {isZenMode && (
        <div
          dir="rtl"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-[#32245E]/95 text-white px-4 py-2 shadow-lg border border-[#8B85C9]/40 backdrop-blur-sm"
        >
          <span className="text-xs font-bold flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-[#F0B775]" />
            وضع التركيز الصافي
          </span>
          {isRunning && (
            <span className="text-xs font-black tabular-nums text-[#F0B775] px-2 py-0.5 rounded-full bg-white/10">
              {formatClock(timer.remainingSeconds)}
            </span>
          )}
          <button
            type="button"
            onClick={toggleZenMode}
            className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white text-[#32245E] hover:bg-[#F3F0FA] transition flex items-center gap-1"
          >
            <Minimize2 className="w-3 h-3" />
            الخروج من وضع التركيز
          </button>
        </div>
      )}

      {/* Session Completion Toast */}
      {completionToast && (
        <div
          dir="rtl"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92vw] rounded-2xl bg-[#4D3C82] text-white px-4 py-3 shadow-2xl border border-[#F0B775]/60 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
            <CheckCircle2 className="w-5 h-5 text-[#F0B775] shrink-0" />
            <span>{completionToast}</span>
          </div>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="إغلاق التنبيه"
            className="p-1 rounded-lg hover:bg-white/15 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Floating Collapsible Focus Timer Dock */}
      <div
        dir="rtl"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-3 md:left-4 z-40 flex flex-col items-start gap-2"
      >
        {expanded && (
          <div className="w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl bg-white border border-[#DCD6F0] shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-black text-[#2D2352] flex items-center gap-1.5">
                  <Timer className="w-4 h-4 text-[#4D3C82]" />
                  {timer.status === 'break' ? 'استراحة قصيرة' : 'مؤقّت التركيز العميق'}
                </div>
                <div className="text-[11px] text-[#6B628A]">
                  يُحفظ تلقائياً ويستمر عند التنقّل
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="تصغير المؤقت"
                className="p-1 rounded-lg hover:bg-[#F3F0FA] text-[#6B628A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Clock & progress */}
            <div className="rounded-xl bg-[#F8F7FC] border border-[#E7E3F3] p-3 text-center space-y-2">
              <div className="text-3xl font-black tabular-nums text-[#4D3C82] tracking-wider">
                {formatClock(timer.remainingSeconds)}
              </div>
              <div className="w-full h-1.5 bg-[#E7E3F3] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    timer.status === 'break' ? 'bg-emerald-500' : 'bg-[#4D3C82]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Presets */}
            <div className="grid grid-cols-3 gap-1.5">
              {PRESET_ORDER.map((pid) => {
                const active = timer.presetId === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => selectPreset(pid)}
                    className={`py-1.5 rounded-lg text-xs font-bold border transition ${
                      active
                        ? 'bg-[#4D3C82] text-white border-[#4D3C82]'
                        : 'bg-white text-[#4D3C82] border-[#D8D2EB] hover:bg-[#F3F0FA]'
                    }`}
                  >
                    {FOCUS_PRESETS[pid].label}
                  </button>
                );
              })}
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (isRunning ? pauseTimer() : startTimer())}
                className="flex-1 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isRunning ? 'إيقاف مؤقت' : timer.status === 'paused' ? 'متابعة' : 'بدء الجلسة'}
              </button>
              <button
                type="button"
                onClick={resetTimer}
                title="إعادة ضبط"
                className="p-2 rounded-xl border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA]"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleMute}
                title={isMuted ? 'تفعيل صوت التنبيه' : 'كتم صوت التنبيه'}
                className="p-2 rounded-xl border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA]"
              >
                {isMuted ? <VolumeX className="w-4 h-4 text-rose-600" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>

            {/* Zen Toggle */}
            <button
              type="button"
              onClick={toggleZenMode}
              className={`w-full py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition ${
                isZenMode
                  ? 'bg-[#FEF5E8] border-[#F0B775] text-[#8A5012]'
                  : 'bg-[#F8F7FC] border-[#DCD6F0] text-[#4D3C82] hover:bg-[#EFEBF9]'
              }`}
            >
              {isZenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isZenMode ? 'الخروج من وضع التركيز' : 'وضع التركيز الصافي (إخفاء التشتّت)'}
            </button>
          </div>
        )}

        {/* Compact Trigger Pill (circular icon-only FAB on mobile when idle) */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label="تركيز"
          title="تركيز"
          className={`h-10 rounded-full shadow-lg border flex items-center justify-center text-xs font-black transition ${
            isRunning || timer.status === 'paused'
              ? 'px-2.5 md:px-3.5 gap-1.5 md:gap-2'
              : 'w-10 p-0 md:w-auto md:px-3.5 md:gap-2'
          } ${
            timer.status === 'break'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : isRunning
              ? 'bg-[#4D3C82] text-white border-[#8B85C9]'
              : 'bg-white/95 backdrop-blur-sm text-[#4D3C82] border-[#DCD6F0] hover:bg-[#F3F0FA]'
          }`}
        >
          <Timer className={`w-4 h-4 shrink-0 ${isRunning ? 'text-[#F0B775]' : 'text-[#4D3C82]'}`} />
          <span
            className={
              isRunning || timer.status === 'paused'
                ? 'tabular-nums'
                : 'hidden md:inline tabular-nums'
            }
          >
            {isRunning || timer.status === 'paused'
              ? formatClock(timer.remainingSeconds)
              : 'تركيز'}
          </span>
        </button>
      </div>
    </>
  );
}
