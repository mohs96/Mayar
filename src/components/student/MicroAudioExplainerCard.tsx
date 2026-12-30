import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Headphones,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';
import { getAuthHeaders, parseJsonResponse } from '../../lib/api';
import { ArabicSpeechSegmentPlayer } from '../../lib/arabicSpeechPlayer';
import {
  cacheAudioScriptInChapter,
  getCachedAudioScriptFromChapter,
} from '../../lib/offlineCurriculumStore';
import type {
  MicroAudioScriptRequest,
  MicroAudioScriptResponse,
} from '../../../shared/focusOfflineTypes';

interface MicroAudioExplainerCardProps {
  request: MicroAudioScriptRequest;
  chapterId?: string;
  autoOpen?: boolean;
  label?: string;
  triggerClassName?: string;
  wrapperClassName?: string;
  onClose?: () => void;
}

const SPEED_OPTIONS = [0.85, 1.0, 1.15, 1.25];

export function MicroAudioExplainerCard({
  request,
  chapterId,
  autoOpen = false,
  label = 'اسمع الفكرة بـ 60 ثانية',
  triggerClassName,
  wrapperClassName,
  onClose,
}: MicroAudioExplainerCardProps) {
  const [open, setOpen] = useState(autoOpen);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [script, setScript] = useState<MicroAudioScriptResponse | null>(null);

  const [hasArabicVoice, setHasArabicVoice] = useState<boolean | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [rate, setRate] = useState(1.0);
  const [showTranscript, setShowTranscript] = useState(false);

  const playerRef = useRef<ArabicSpeechSegmentPlayer | null>(null);
  const visualFallbackTimerRef = useRef<number | null>(null);

  const clearVisualTimer = () => {
    if (visualFallbackTimerRef.current) {
      window.clearInterval(visualFallbackTimerRef.current);
      visualFallbackTimerRef.current = null;
    }
  };

  useEffect(() => {
    const player = new ArabicSpeechSegmentPlayer({
      onSegmentChange: (idx) => setActiveSegIdx(idx),
      onComplete: () => {
        setIsPlaying(false);
        setActiveSegIdx(0);
      },
      onError: () => {
        // Gracefully degrade to visual auto-advance mode without crashing
        setHasArabicVoice(false);
        setIsPlaying(false);
      },
    });
    playerRef.current = player;

    void player.init().then((status) => {
      setHasArabicVoice(status.supported && status.hasArabicVoice);
    });

    return () => {
      clearVisualTimer();
      player.stop();
    };
  }, []);

  // Visual auto-advance fallback when browser has no Arabic TTS voice
  useEffect(() => {
    clearVisualTimer();
    if (!isPlaying || !script || hasArabicVoice !== false) return;

    const intervalMs = Math.round(12000 / rate);
    visualFallbackTimerRef.current = window.setInterval(() => {
      setActiveSegIdx((prev) => {
        if (prev + 1 >= script.spokenSegments.length) {
          setIsPlaying(false);
          clearVisualTimer();
          return 0;
        }
        return prev + 1;
      });
    }, intervalMs);

    return clearVisualTimer;
  }, [isPlaying, script, hasArabicVoice, rate]);

  const loadScriptAndOpen = async () => {
    setOpen(true);
    if (script) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      // 1. Check IndexedDB chapter pack cache first (works 100% offline!)
      const cached = await getCachedAudioScriptFromChapter(chapterId, request.targetId);
      if (cached) {
        setScript(cached);
        setLoading(false);
        return;
      }

      // 2. If offline and uncached, show crisp Arabic notice instead of failing raw fetch
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setErrorMsg('هذا الشرح الصوتي غير محفوظ أوفلاين — سيصبح متاحاً فور عودة الإنترنت');
        setLoading(false);
        return;
      }

      // 3. Call unified server endpoint
      const headers = await getAuthHeaders();
      const res = await fetch('/api/student/focus-audio/micro-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(request),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(data?.error || 'تعذر تجهيز الشرح الصوتي الآن.');
      }

      const loadedScript = data as MicroAudioScriptResponse;
      setScript(loadedScript);

      // Persist inside IndexedDB chapter pack automatically if chapter is saved offline
      if (chapterId) {
        void cacheAudioScriptInChapter(chapterId, loadedScript).catch(() => {});
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'تعذر توليد الشرح الصوتي الآن.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoOpen && !script && !loading) {
      void loadScriptAndOpen();
    }
  }, [autoOpen]);

  const handlePlayToggle = () => {
    if (!script) return;
    if (isPlaying) {
      setIsPlaying(false);
      playerRef.current?.pause();
      clearVisualTimer();
      return;
    }

    setIsPlaying(true);
    if (hasArabicVoice && playerRef.current) {
      playerRef.current.setRate(rate);
      playerRef.current.playSegments(script.spokenSegments, activeSegIdx);
    }
  };

  const handleRestart = () => {
    if (!script) return;
    playerRef.current?.stop();
    clearVisualTimer();
    setActiveSegIdx(0);
    setIsPlaying(true);
    if (hasArabicVoice && playerRef.current) {
      playerRef.current.setRate(rate);
      playerRef.current.playSegments(script.spokenSegments, 0);
    }
  };

  const handleSpeedCycle = () => {
    const idx = SPEED_OPTIONS.indexOf(rate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setRate(next);
    playerRef.current?.setRate(next);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => void loadScriptAndOpen()}
        className={
          triggerClassName ||
          'px-3 py-1.5 rounded-xl bg-[#EFEBF9] hover:bg-[#E2DAF5] border border-[#C9C0E8] text-[#4D3C82] text-xs font-bold flex items-center gap-1.5 transition'
        }
      >
        <Headphones className="w-3.5 h-3.5 text-[#4D3C82] shrink-0" />
        <span className="leading-tight">{label}</span>
      </button>
    );
  }

  const activeSeg = script?.spokenSegments[activeSegIdx] || null;
  const progressPct =
    script && script.spokenSegments.length > 0
      ? ((activeSegIdx + 1) / script.spokenSegments.length) * 100
      : 0;

  return (
    <div
      dir="rtl"
      className={`rounded-2xl bg-gradient-to-l from-[#F4F1FC] to-white border-2 border-[#8B85C9]/60 p-4 space-y-3 shadow-sm ${wrapperClassName || ''}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-black text-[#4D3C82]">
          <Headphones className="w-4 h-4 text-[#F0B775]" />
          <span>{script?.titleAr || label}</span>
          {script && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-[#D8D2EB] text-[#6B628A]">
              ~{script.estimatedSeconds} ث
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            playerRef.current?.stop();
            clearVisualTimer();
            setIsPlaying(false);
            setOpen(false);
            onClose?.();
          }}
          className="text-[11px] font-bold text-[#6B628A] hover:text-[#4D3C82] px-2 py-1 rounded-lg hover:bg-white"
        >
          إغلاق
        </button>
      </div>

      {/* Loading */}
      {loading && (
        <div className="py-4 flex items-center justify-center gap-2 text-xs font-bold text-[#4D3C82]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>جارٍ تحويل الفكرة إلى شرح صوتي عربي واضح...</span>
        </div>
      )}

      {/* Error / Offline Uncached */}
      {errorMsg && !loading && (
        <div className="rounded-xl bg-[#FEF5E8] border border-[#F0B775] p-3 text-xs font-bold text-[#8A5012] flex items-start gap-2">
          <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1.5">
            <p>{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadScriptAndOpen()}
              className="px-2.5 py-1 rounded-lg bg-white border border-[#F0B775]/70 text-[11px] font-bold text-[#8A5012]"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      )}

      {/* Player Body */}
      {script && activeSeg && !loading && (
        <div className="space-y-3">
          {hasArabicVoice === false && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
              <VolumeX className="w-3.5 h-3.5 shrink-0" />
              <span>وضع الشرح السريع المتتابع (بدون صوت متاح على هذا المتصفح)</span>
            </div>
          )}

          {/* Progress bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#6B628A]">
              <span>
                مقطع {activeSegIdx + 1} من {script.spokenSegments.length} — {activeSeg.visualCueAr}
              </span>
              {script.cached && <span className="text-emerald-700">محفوظ أوفلاين ✓</span>}
            </div>
            <div className="h-1.5 rounded-full bg-[#E7E3F3] overflow-hidden">
              <div
                className="h-full bg-[#4D3C82] transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Active Segment Visual Highlight */}
          <div className="rounded-xl bg-white border border-[#DCD6F0] p-3.5 space-y-2">
            <p className="text-xs sm:text-sm font-semibold text-[#2D2352] leading-relaxed">
              {activeSeg.spokenArabicText}
            </p>
            {activeSeg.mathLatex && (
              <div className="rounded-lg bg-[#FAF9FE] border border-[#E7E3F3] p-2.5 text-center overflow-x-auto">
                <MathMarkdown
                  content={`$$${activeSeg.mathLatex.replace(/^\$\$|\$\$$/g, '')}$$`}
                />
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePlayToggle}
                className="px-3.5 py-2 rounded-xl bg-[#4D3C82] hover:bg-[#3F306E] text-white text-xs font-bold flex items-center gap-1.5 transition"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                title="من البداية"
                className="p-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] hover:bg-[#F3F0FA]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              {activeSegIdx < script.spokenSegments.length - 1 && (
                <button
                  type="button"
                  onClick={() => {
                    playerRef.current?.stop();
                    clearVisualTimer();
                    setIsPlaying(false);
                    setActiveSegIdx((i) => Math.min(script.spokenSegments.length - 1, i + 1));
                  }}
                  className="px-2.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] text-[11px] font-bold flex items-center gap-1"
                >
                  التالي
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSpeedCycle}
                className="px-2.5 py-2 rounded-xl bg-white border border-[#D8D2EB] text-[#4D3C82] text-[11px] font-black tabular-nums"
              >
                {rate}x
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className="text-[11px] font-bold text-[#4D3C82] flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-white"
            >
              <span>النص الكامل</span>
              {showTranscript ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Collapsible Transcript */}
          {showTranscript && (
            <div className="space-y-1.5 pt-2 border-t border-[#E7E3F3]">
              {script.spokenSegments.map((seg, i) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => {
                    setActiveSegIdx(i);
                    if (isPlaying && hasArabicVoice && playerRef.current) {
                      playerRef.current.playSegments(script.spokenSegments, i);
                    }
                  }}
                  className={`w-full text-right rounded-xl p-2.5 text-xs transition border ${
                    i === activeSegIdx
                      ? 'bg-[#EFEBF9] border-[#8B85C9] text-[#2D2352] font-bold'
                      : 'bg-white border-[#EFEBF9] text-[#6B628A] hover:bg-[#FAF9FE]'
                  }`}
                >
                  <div className="text-[10px] font-black text-[#4D3C82] mb-0.5">
                    {i + 1}. {seg.visualCueAr}
                  </div>
                  <div>{seg.spokenArabicText}</div>
                </button>
              ))}
              {script.takeawayAr && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs font-bold text-emerald-900 flex items-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
                  <span>الخلاصة: {script.takeawayAr}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
