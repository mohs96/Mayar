import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Languages,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Play,
  Square,
  RotateCcw,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  ArrowLeftRight,
  Radio,
} from 'lucide-react';
import { cn } from '../../components/ui/Button';
import {
  DEFAULT_TRANSLATION_LANGUAGES,
  DEFAULT_VOICE_OPTIONS,
  LiveTranslateLanguage,
  LiveTranslateSessionController,
  LiveTranslateStatus,
  LiveTranslateVoice,
  fetchLiveTranslateOptions,
} from '../../services/liveTranslateClient';

interface TranslationTurn {
  id: string;
  timestamp: string;
  targetLang: string;
  originalText: string;
  translatedText: string;
  wasInterrupted?: boolean;
}

function formatTimeNow(): string {
  try {
    return new Date().toLocaleTimeString('ar-IQ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
}

export function LiveTranslatePage() {
  const [languages, setLanguages] = useState<LiveTranslateLanguage[]>(
    DEFAULT_TRANSLATION_LANGUAGES
  );
  const [voices, setVoices] = useState<LiveTranslateVoice[]>(DEFAULT_VOICE_OPTIONS);
  const [serverConfigured, setServerConfigured] = useState<boolean>(true);
  const [wsSupported, setWsSupported] = useState<boolean>(true);
  const [externalWsUrl, setExternalWsUrl] = useState<string>('');
  const [loadingOptions, setLoadingOptions] = useState<boolean>(true);

  const [targetLang, setTargetLang] = useState<string>('en');
  const [selectedVoice, setSelectedVoice] = useState<string>('mirror');
  const [echoTargetLanguage, setEchoTargetLanguage] = useState<boolean>(true);

  const [status, setStatus] = useState<LiveTranslateStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState<boolean>(false);

  const [micLevel, setMicLevel] = useState<number>(0);
  const [outputLevel, setOutputLevel] = useState<number>(0);

  const [turns, setTurns] = useState<TranslationTurn[]>([]);
  const [activeInputText, setActiveInputText] = useState<string>('');
  const [activeOutputText, setActiveOutputText] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Refs used inside audio/WebSocket callbacks so stale closures never drop fragments
  const activeInputRef = useRef<string>('');
  const activeOutputRef = useRef<string>('');
  const targetLangRef = useRef<string>(targetLang);
  const controllerRef = useRef<LiveTranslateSessionController | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    targetLangRef.current = targetLang;
  }, [targetLang]);

  useEffect(() => {
    let mounted = true;
    fetchLiveTranslateOptions()
      .then((res) => {
        if (!mounted) return;
        if (Array.isArray(res.languages) && res.languages.length > 0) {
          setLanguages(res.languages);
        }
        if (Array.isArray(res.voices) && res.voices.length > 0) {
          setVoices(res.voices);
        }
        setServerConfigured(Boolean(res.configured));
        setWsSupported(res.wsSupported !== false);
        setExternalWsUrl(typeof res.wsUrl === 'string' ? res.wsUrl : '');
      })
      .catch(() => {
        // Keep safe built-in language/voice defaults if options endpoint is temporarily unreachable
      })
      .finally(() => {
        if (mounted) setLoadingOptions(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const commitActiveTurn = (wasInterrupted = false) => {
    const orig = activeInputRef.current.trim();
    const trans = activeOutputRef.current.trim();
    if (!orig && !trans) return;

    const entry: TranslationTurn = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatTimeNow(),
      targetLang: targetLangRef.current,
      originalText: orig,
      translatedText: trans,
      wasInterrupted,
    };

    activeInputRef.current = '';
    activeOutputRef.current = '';
    setActiveInputText('');
    setActiveOutputText('');
    setTurns((prev) => [...prev, entry]);
  };

  useEffect(() => {
    const controller = new LiveTranslateSessionController({
      onStatusChange: (nextStatus, msg) => {
        setStatus(nextStatus);
        if (nextStatus === 'error' && msg) {
          setErrorMessage(msg);
          commitActiveTurn(true);
        } else if (nextStatus === 'closed' || nextStatus === 'idle') {
          commitActiveTurn(false);
          if (msg) setErrorMessage(msg);
        } else if (nextStatus === 'active') {
          setErrorMessage('');
        }
      },
      onInputTranscript: (chunk) => {
        if (!chunk) return;
        activeInputRef.current += chunk;
        setActiveInputText(activeInputRef.current);
      },
      onOutputTranscript: (chunk) => {
        if (!chunk) return;
        activeOutputRef.current += chunk;
        setActiveOutputText(activeOutputRef.current);
      },
      onTurnComplete: () => {
        commitActiveTurn(false);
      },
      onInterrupted: () => {
        commitActiveTurn(true);
      },
      onMicLevel: (lvl) => {
        setMicLevel(lvl);
      },
      onOutputLevel: (lvl) => {
        setOutputLevel(lvl);
      },
    });

    controllerRef.current = controller;

    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, activeInputText, activeOutputText]);

  const currentLangMeta = useMemo(
    () => languages.find((l) => l.code === targetLang) || languages[0],
    [languages, targetLang]
  );

  const isStreaming = status === 'active' || status === 'connecting';

  const handleStart = async () => {
    if (!controllerRef.current || isStreaming) return;
    setErrorMessage('');
    activeInputRef.current = '';
    activeOutputRef.current = '';
    setActiveInputText('');
    setActiveOutputText('');
    controllerRef.current.setMicMuted(isMicMuted);
    controllerRef.current.setSpeakerMuted(isSpeakerMuted);

    try {
      await controllerRef.current.start({
        targetLang,
        voice: selectedVoice,
        echoTargetLanguage,
        ...(externalWsUrl ? { wsUrl: externalWsUrl } : {}),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر تشغيل الترجمة الصوتية الفورية.';
      setErrorMessage(message);
    }
  };

  const handleStop = () => {
    controllerRef.current?.stop();
    commitActiveTurn(false);
    setMicLevel(0);
    setOutputLevel(0);
  };

  const handleToggleMicMute = () => {
    const next = !isMicMuted;
    setIsMicMuted(next);
    controllerRef.current?.setMicMuted(next);
  };

  const handleToggleSpeakerMute = () => {
    const next = !isSpeakerMuted;
    setIsSpeakerMuted(next);
    controllerRef.current?.setSpeakerMuted(next);
  };

  const handleQuickSwapArabicEnglish = () => {
    if (isStreaming) return;
    setTargetLang((prev) => (prev === 'en' ? 'ar' : 'en'));
  };

  const handleClearTranscript = () => {
    activeInputRef.current = '';
    activeOutputRef.current = '';
    setActiveInputText('');
    setActiveOutputText('');
    setTurns([]);
  };

  const handleCopyAll = async () => {
    const allLines = turns
      .map((t) => {
        const lines: string[] = [];
        if (t.originalText) lines.push(`المتحدث: ${t.originalText}`);
        if (t.translatedText) lines.push(`الترجمة (${t.targetLang}): ${t.translatedText}`);
        return lines.join('\n');
      })
      .filter(Boolean)
      .join('\n\n');

    if (!allLines) return;
    try {
      await navigator.clipboard.writeText(allLines);
      setCopiedId('all');
      window.setTimeout(() => setCopiedId((prev) => (prev === 'all' ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyTurn = async (turn: TranslationTurn) => {
    const text = [turn.originalText, turn.translatedText].filter(Boolean).join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(turn.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === turn.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const statusBadgeText = useMemo(() => {
    switch (status) {
      case 'connecting':
        return 'جاري فتح قناة الصوت الفورية...';
      case 'active':
        return `البث الفوري نشط — الترجمة إلى ${currentLangMeta?.labelAr || targetLang}`;
      case 'error':
        return 'تعذر الاتصال الصوتي';
      case 'closed':
        return 'انتهت الجلسة الصوتية';
      default:
        return 'جاهز للبدء';
    }
  }, [status, currentLangMeta, targetLang]);

  return (
    <div className="space-y-6 font-cairo max-w-6xl mx-auto">
      {/* Page Header */}
      <header className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary-600 text-white flex items-center justify-center shrink-0">
              <Languages className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                الترجمة الصوتية الفورية
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 font-tajawal">
                تحدث مباشرة عبر الميكروفون للاستماع الفوري إلى الترجمة الصوتية والنصية مع الحفاظ على السياق التعليمي.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            className={cn(
              'flex items-center gap-2 px-3.5 min-h-[40px] rounded-xl border text-xs font-bold',
              status === 'active'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : status === 'connecting'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : status === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            )}
          >
            <Radio
              className={cn(
                'w-4 h-4 shrink-0',
                status === 'active'
                  ? 'text-emerald-600 animate-pulse'
                  : status === 'connecting'
                  ? 'text-amber-600 animate-pulse'
                  : status === 'error'
                  ? 'text-rose-600'
                  : 'text-slate-400'
              )}
            />
            <span className="whitespace-nowrap">{statusBadgeText}</span>
          </div>
        </div>
      </header>

      {!wsSupported && !loadingOptions && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-amber-900 text-sm">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="font-tajawal leading-relaxed">
            الترجمة الصوتية الفورية تتطلب اتصال WebSocket مستمر، وهي غير مدعومة مباشرة على استضافة Vercel بدون رابط خادم وسيط خارجي (LIVE_TRANSLATE_WS_URL).
          </p>
        </div>
      )}

      {!serverConfigured && wsSupported && !loadingOptions && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-amber-900 text-sm">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="font-tajawal leading-relaxed">
            مفتاح خدمة الذكاء الاصطناعي على الخادم غير مهيأ حالياً. تأكد من إعداد المتغيرات البيئية للخادم قبل تشغيل الجلسة.
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3 text-rose-900 text-sm"
        >
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">تنبيه الجلسة الصوتية</p>
            <p className="font-tajawal text-rose-800">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Control Stage + Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left/Right Settings & Session Controls */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <h2 className="text-base font-black text-slate-900">إعدادات الجلسة الصوتية</h2>
            <button
              type="button"
              onClick={handleQuickSwapArabicEnglish}
              disabled={isStreaming}
              className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{targetLang === 'en' ? 'تبديل إلى العربية' : 'تبديل إلى الإنجليزية'}</span>
            </button>
          </div>

          <div className="space-y-4">
            {/* Target Language */}
            <div className="space-y-1.5">
              <label
                htmlFor="live-translate-lang"
                className="block text-xs font-bold text-slate-700"
              >
                لغة الترجمة المطلوبة
              </label>
              <select
                id="live-translate-lang"
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                disabled={isStreaming}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-60"
              >
                {languages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.labelAr} ({lang.nativeLabel})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 font-tajawal">
                عند التحدث بالعربية واخترت الإنجليزية سيتم نطق الترجمة وكتابتها بالإنجليزية فوراً، والعكس صحيح.
              </p>
            </div>

            {/* Voice Selection */}
            <div className="space-y-1.5">
              <label
                htmlFor="live-translate-voice"
                className="block text-xs font-bold text-slate-700"
              >
                صوت النطق المترجم
              </label>
              <select
                id="live-translate-voice"
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                disabled={isStreaming}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-60"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.labelAr} — {v.descriptionAr}
                  </option>
                ))}
              </select>
            </div>

            {/* Echo Target Language Toggle */}
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={echoTargetLanguage}
                onChange={(e) => setEchoTargetLanguage(e.target.checked)}
                disabled={isStreaming}
                className="mt-1 w-4 h-4 accent-primary-600 rounded shrink-0"
              />
              <div className="space-y-0.5">
                <span className="block text-xs font-bold text-slate-900">
                  تأكيد الترجمة حتى عند التحدث بنفس اللغة الهدف
                </span>
                <span className="block text-[11px] text-slate-500 font-tajawal">
                  يبقي الصوت المترجم مستجيباً في الحوارات ثنائية الاتجاه عند التبديل السريع بين لغتين.
                </span>
              </div>
            </label>
          </div>

          {/* Primary Start / Stop Action + Audio Controls */}
          <div className="pt-2 space-y-3">
            {!isStreaming ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={!serverConfigured}
                className="w-full min-h-[48px] px-5 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>بدء الترجمة الصوتية المباشرة</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                disabled={status === 'connecting'}
                className="w-full min-h-[48px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-70 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                {status === 'connecting' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري الاتصال...</span>
                  </>
                ) : (
                  <>
                    <Square className="w-4 h-4 fill-current" />
                    <span>إنهاء الجلسة الصوتية</span>
                  </>
                )}
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleToggleMicMute}
                className={cn(
                  'min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0',
                  isMicMuted
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                )}
              >
                {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isMicMuted ? 'الميكروفون مكتوم' : 'كتم الميكروفون'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleSpeakerMute}
                className={cn(
                  'min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0',
                  isSpeakerMuted
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                )}
              >
                {isSpeakerMuted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
                <span>{isSpeakerMuted ? 'السماعة مكتومة' : 'كتم الصوت المترجم'}</span>
              </button>
            </div>
          </div>

          {/* Live Audio Activity Meters (driven purely by actual Web Audio RMS levels) */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-primary-600" />
                  <span>مستوى صوت الميكروفون (16 kHz)</span>
                </span>
                <span className="tabular-nums text-slate-500">
                  {Math.round(micLevel * 100)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-75',
                    isMicMuted ? 'bg-slate-400' : 'bg-primary-600'
                  )}
                  style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>مستوى نطق الترجمة (24 kHz)</span>
                </span>
                <span className="tabular-nums text-slate-500">
                  {Math.round(outputLevel * 100)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-75',
                    isSpeakerMuted ? 'bg-slate-400' : 'bg-emerald-600'
                  )}
                  style={{ width: `${Math.min(100, Math.round(outputLevel * 100))}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Live Transcript Feed */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col min-h-[460px] max-h-[680px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 mb-4">
            <div>
              <h2 className="text-base font-black text-slate-900">النص المباشر والترجمة</h2>
              <p className="text-xs text-slate-500 font-tajawal">
                يعرض كلام المتحدث والنص المترجم لحظياً مع إمكانية النسخ للمذاكرة.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyAll}
                disabled={turns.length === 0}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                {copiedId === 'all' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ الكل</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleClearTranscript}
                disabled={turns.length === 0 && !activeInputText && !activeOutputText}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>مسح السجل</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3.5 pr-1">
            {turns.length === 0 && !activeInputText && !activeOutputText ? (
              <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center px-6 py-10 border border-dashed border-slate-200 rounded-2xl bg-slate-50/60">
                <div className="w-14 h-14 rounded-2xl bg-primary-50 text-primary-600 flex items-center justify-center mb-3 border border-primary-100">
                  <Mic className="w-7 h-7" />
                </div>
                <h3 className="text-base font-black text-slate-900 mb-1">
                  {status === 'active'
                    ? 'الجلسة جاهزة — تفضل بالتحدث الآن'
                    : 'ابدأ جلسة الترجمة الصوتية الفورية'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 font-tajawal max-w-md leading-relaxed">
                  اختر لغة الترجمة المطلوبة واضغط على زر البدء، ثم تحدث بوضوح باللغة العربية أو أي لغة أخرى لسماع الترجمة الفورية وقراءة النص بالتزامن.
                </p>
              </div>
            ) : (
              <>
                {turns.map((turn) => (
                  <article
                    key={turn.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-bold tabular-nums">{turn.timestamp}</span>
                      <div className="flex items-center gap-2">
                        {turn.wasInterrupted && (
                          <span className="text-amber-700 font-bold">تمت مقاطعة الدور</span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyTurn(turn)}
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 font-bold"
                        >
                          {copiedId === turn.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>نسخ</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="bg-white border border-slate-200/80 rounded-xl p-3 space-y-1">
                        <p className="text-[11px] font-bold text-slate-500">كلام المتحدث</p>
                        <p className="text-sm text-slate-900 font-tajawal leading-relaxed whitespace-pre-wrap">
                          {turn.originalText || '—'}
                        </p>
                      </div>

                      <div
                        dir="auto"
                        className="bg-primary-50/60 border border-primary-100 rounded-xl p-3 space-y-1"
                      >
                        <p className="text-[11px] font-bold text-primary-700">
                          الترجمة الفورية ({turn.targetLang.toUpperCase()})
                        </p>
                        <p className="text-sm text-slate-900 font-tajawal leading-relaxed whitespace-pre-wrap">
                          {turn.translatedText || '—'}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}

                {(activeInputText || activeOutputText) && (
                  <article className="rounded-2xl border-2 border-primary-200 bg-primary-50/30 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-primary-700">
                      <span className="w-2 h-2 rounded-full bg-primary-600 animate-pulse" />
                      <span>ترجمة مباشرة جارية...</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1">
                        <p className="text-[11px] font-bold text-slate-500">كلام المتحدث</p>
                        <p className="text-sm text-slate-900 font-tajawal leading-relaxed whitespace-pre-wrap">
                          {activeInputText || '...'}
                        </p>
                      </div>

                      <div
                        dir="auto"
                        className="bg-white border border-primary-200 rounded-xl p-3 space-y-1"
                      >
                        <p className="text-[11px] font-bold text-primary-700">
                          الترجمة الفورية ({targetLang.toUpperCase()})
                        </p>
                        <p className="text-sm text-slate-900 font-tajawal leading-relaxed whitespace-pre-wrap">
                          {activeOutputText || '...'}
                        </p>
                      </div>
                    </div>
                  </article>
                )}
              </>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>
      </div>
    </div>
  );
}
