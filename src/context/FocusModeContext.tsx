import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { enqueueOfflineEvent } from '../lib/offlineSyncQueue';
import type { FocusPresetId, FocusStatsState } from '../../shared/focusOfflineTypes';

export const FOCUS_PRESETS: Record<FocusPresetId, { label: string; minutes: number }> = {
  sprint_15: { label: '15 د', minutes: 15 },
  pomodoro_25: { label: '25 د', minutes: 25 },
  deep_45: { label: '45 د', minutes: 45 },
};

const TIMER_STORAGE_KEY = 'miyar_focus_timer_v1';
const ZEN_STORAGE_KEY = 'miyar_focus_zen_v1';
const MUTE_STORAGE_KEY = 'miyar_focus_mute_v1';

interface FocusTimerState {
  status: 'idle' | 'running' | 'paused' | 'break';
  presetId: FocusPresetId;
  remainingSeconds: number;
  totalSeconds: number;
  targetEndEpochMs: number | null;
  activeLabel?: string;
}

interface FocusModeContextValue {
  isZenMode: boolean;
  setZenMode: (value: boolean) => void;
  toggleZenMode: () => void;
  isMuted: boolean;
  toggleMute: () => void;
  timer: FocusTimerState;
  focusStats: FocusStatsState | null;
  completionToast: string | null;
  dismissToast: () => void;
  selectPreset: (preset: FocusPresetId) => void;
  startTimer: (label?: string) => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  refreshFocusStats: () => Promise<void>;
}

const DEFAULT_TIMER: FocusTimerState = {
  status: 'idle',
  presetId: 'pomodoro_25',
  remainingSeconds: 25 * 60,
  totalSeconds: 25 * 60,
  targetEndEpochMs: null,
};

function readInitialTimer(): FocusTimerState {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return DEFAULT_TIMER;
    const parsed = JSON.parse(raw) as Partial<FocusTimerState>;
    const presetId: FocusPresetId =
      parsed.presetId && parsed.presetId in FOCUS_PRESETS
        ? (parsed.presetId as FocusPresetId)
        : 'pomodoro_25';
    const totalSeconds =
      typeof parsed.totalSeconds === 'number' && parsed.totalSeconds >= 60
        ? parsed.totalSeconds
        : FOCUS_PRESETS[presetId].minutes * 60;

    if (
      (parsed.status === 'running' || parsed.status === 'break') &&
      typeof parsed.targetEndEpochMs === 'number'
    ) {
      const rem = Math.max(0, Math.round((parsed.targetEndEpochMs - Date.now()) / 1000));
      if (rem > 0) {
        return {
          status: parsed.status,
          presetId,
          remainingSeconds: rem,
          totalSeconds,
          targetEndEpochMs: parsed.targetEndEpochMs,
          activeLabel: parsed.activeLabel,
        };
      }
      return { ...DEFAULT_TIMER, presetId, totalSeconds, remainingSeconds: totalSeconds };
    }

    return {
      status: parsed.status === 'paused' ? 'paused' : 'idle',
      presetId,
      remainingSeconds:
        typeof parsed.remainingSeconds === 'number' && parsed.remainingSeconds > 0
          ? Math.min(totalSeconds, Math.round(parsed.remainingSeconds))
          : totalSeconds,
      totalSeconds,
      targetEndEpochMs: null,
      activeLabel: parsed.activeLabel,
    };
  } catch {
    return DEFAULT_TIMER;
  }
}

function playSoftCompletionChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [523.25, 659.25]; // C5 -> E5 gentle chime
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);
      gain.gain.setValueAtTime(0.001, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.18 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.7);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 1400);
  } catch {
    // AudioContext blocked or unsupported
  }
}

const FocusModeContext = createContext<FocusModeContextValue | null>(null);

export function FocusModeProvider({ children }: { children: React.ReactNode }) {
  const [isZenMode, setIsZenMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ZEN_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [timer, setTimer] = useState<FocusTimerState>(readInitialTimer);
  const [focusStats, setFocusStats] = useState<FocusStatsState | null>(null);
  const [completionToast, setCompletionToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;

  const showCompletionToast = useCallback((msg: string) => {
    setCompletionToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setCompletionToast(null), 6500);
  }, []);

  const refreshFocusStats = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization && !headers.authorization) return;
      const res = await fetch('/api/student/focus-audio/focus-stats', { headers });
      if (!res.ok) return;
      const data = await parseJsonResponse(res);
      if (data?.focusStats) setFocusStats(data.focusStats as FocusStatsState);
    } catch {
      // non-blocking
    }
  }, []);

  const logCompletedSession = useCallback(async (minutes: number, presetId: FocusPresetId) => {
    const safeMinutes = Math.max(5, Math.min(180, Math.round(minutes)));
    const payload = { minutes: safeMinutes, presetId };

    // Optimistically reflect locally
    setFocusStats((prev) => {
      const todayIso = new Date().toISOString().slice(0, 10);
      if (!prev) {
        return {
          totalFocusMinutes: safeMinutes,
          completedSessions: 1,
          todayDateIso: todayIso,
          todayFocusMinutes: safeMinutes,
          recentDays: [{ dateIso: todayIso, minutes: safeMinutes }],
        };
      }
      const nextDays = [...(prev.recentDays || [])];
      const existing = nextDays.find((d) => d.dateIso === todayIso);
      if (existing) existing.minutes += safeMinutes;
      else nextDays.push({ dateIso: todayIso, minutes: safeMinutes });
      return {
        totalFocusMinutes: prev.totalFocusMinutes + safeMinutes,
        completedSessions: prev.completedSessions + 1,
        todayDateIso: todayIso,
        todayFocusMinutes: (prev.todayDateIso === todayIso ? prev.todayFocusMinutes : 0) + safeMinutes,
        recentDays: nextDays.slice(-14),
      };
    });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueOfflineEvent({
        endpoint: '/api/student/focus-audio/log-focus',
        payload,
      });
      return;
    }

    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization && !headers.authorization) return;
      const res = await fetch('/api/student/focus-audio/log-focus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await parseJsonResponse(res);
        if (data?.focusStats) setFocusStats(data.focusStats as FocusStatsState);
      } else if (res.status >= 500) {
        await enqueueOfflineEvent({
          endpoint: '/api/student/focus-audio/log-focus',
          payload,
        });
      }
    } catch {
      await enqueueOfflineEvent({
        endpoint: '/api/student/focus-audio/log-focus',
        payload,
      });
    }
  }, []);

  useEffect(() => {
    void refreshFocusStats();
  }, [refreshFocusStats]);

  useEffect(() => {
    try {
      localStorage.setItem(ZEN_STORAGE_KEY, isZenMode ? '1' : '0');
    } catch {
      // ignore
    }
  }, [isZenMode]);

  useEffect(() => {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, isMuted ? '1' : '0');
    } catch {
      // ignore
    }
  }, [isMuted]);

  useEffect(() => {
    try {
      localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timer));
    } catch {
      // ignore
    }
  }, [timer]);

  // Accurate epoch-based ticker (survives tab sleep & refreshes)
  useEffect(() => {
    if (timer.status !== 'running' && timer.status !== 'break') return;
    const interval = window.setInterval(() => {
      setTimer((prev) => {
        if ((prev.status !== 'running' && prev.status !== 'break') || !prev.targetEndEpochMs) {
          return prev;
        }
        const rem = Math.max(0, Math.round((prev.targetEndEpochMs - Date.now()) / 1000));
        if (rem > 0) {
          if (rem === prev.remainingSeconds) return prev;
          return { ...prev, remainingSeconds: rem };
        }

        // Session finished!
        if (!mutedRef.current) playSoftCompletionChime();

        if (prev.status === 'running') {
          const completedMinutes = Math.round(prev.totalSeconds / 60);
          void logCompletedSession(completedMinutes, prev.presetId);
          showCompletionToast(
            `أحسنت! أتممت جلسة تركيز ${completedMinutes} دقيقة — استرح 5 دقائق الآن`
          );
          return {
            status: 'break',
            presetId: prev.presetId,
            totalSeconds: 5 * 60,
            remainingSeconds: 5 * 60,
            targetEndEpochMs: Date.now() + 5 * 60 * 1000,
            activeLabel: 'استراحة قصيرة',
          };
        }

        // Break finished
        showCompletionToast('انتهت الاستراحة — جاهز لجلسة تركيز جديدة؟');
        const nextTotal = FOCUS_PRESETS[prev.presetId].minutes * 60;
        return {
          status: 'idle',
          presetId: prev.presetId,
          totalSeconds: nextTotal,
          remainingSeconds: nextTotal,
          targetEndEpochMs: null,
        };
      });
    }, 500);

    return () => window.clearInterval(interval);
  }, [timer.status, logCompletedSession, showCompletionToast]);

  const setZenMode = useCallback((value: boolean) => setIsZenMode(value), []);
  const toggleZenMode = useCallback(() => setIsZenMode((v) => !v), []);
  const toggleMute = useCallback(() => setIsMuted((v) => !v), []);

  const selectPreset = useCallback((presetId: FocusPresetId) => {
    const secs = FOCUS_PRESETS[presetId].minutes * 60;
    setTimer({
      status: 'idle',
      presetId,
      remainingSeconds: secs,
      totalSeconds: secs,
      targetEndEpochMs: null,
    });
  }, []);

  const startTimer = useCallback((label?: string) => {
    setTimer((prev) => {
      const rem = prev.remainingSeconds > 0 ? prev.remainingSeconds : FOCUS_PRESETS[prev.presetId].minutes * 60;
      return {
        ...prev,
        status: prev.status === 'break' ? 'break' : 'running',
        remainingSeconds: rem,
        targetEndEpochMs: Date.now() + rem * 1000,
        activeLabel: label ?? prev.activeLabel,
      };
    });
  }, []);

  const pauseTimer = useCallback(() => {
    setTimer((prev) => {
      if (prev.status !== 'running' && prev.status !== 'break') return prev;
      const rem = prev.targetEndEpochMs
        ? Math.max(1, Math.round((prev.targetEndEpochMs - Date.now()) / 1000))
        : prev.remainingSeconds;
      return {
        ...prev,
        status: 'paused',
        remainingSeconds: rem,
        targetEndEpochMs: null,
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    setTimer((prev) => {
      const secs = FOCUS_PRESETS[prev.presetId].minutes * 60;
      return {
        status: 'idle',
        presetId: prev.presetId,
        remainingSeconds: secs,
        totalSeconds: secs,
        targetEndEpochMs: null,
      };
    });
  }, []);

  return (
    <FocusModeContext.Provider
      value={{
        isZenMode,
        setZenMode,
        toggleZenMode,
        isMuted,
        toggleMute,
        timer,
        focusStats,
        completionToast,
        dismissToast: () => setCompletionToast(null),
        selectPreset,
        startTimer,
        pauseTimer,
        resetTimer,
        refreshFocusStats,
      }}
    >
      {children}
    </FocusModeContext.Provider>
  );
}

export function useFocusMode() {
  const ctx = useContext(FocusModeContext);
  if (!ctx) {
    throw new Error('useFocusMode must be used within FocusModeProvider');
  }
  return ctx;
}
