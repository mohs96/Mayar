import type { MicroAudioSegment } from '../../shared/focusOfflineTypes';

const PREFERRED_AR_LANGS = ['ar-iq', 'ar-sa', 'ar-ae', 'ar-eg', 'ar'];

export interface SpeechCallbacks {
  onSegmentChange: (index: number) => void;
  onComplete: () => void;
  onError: (message: string) => void;
}

export interface ArabicVoiceStatus {
  supported: boolean;
  hasArabicVoice: boolean;
  voiceName: string | null;
}

function getSpeechSynthesisSafe(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  return window.speechSynthesis;
}

function pickBestArabicVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;
  for (const code of PREFERRED_AR_LANGS) {
    const exact = voices.find((v) => v.lang.toLowerCase() === code);
    if (exact) return exact;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('ar')) || null;
}

export async function detectArabicVoice(timeoutMs = 700): Promise<ArabicVoiceStatus> {
  const synth = getSpeechSynthesisSafe();
  if (!synth) {
    return { supported: false, hasArabicVoice: false, voiceName: null };
  }

  let voices = synth.getVoices();
  if (voices.length === 0) {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      synth.addEventListener(
        'voiceschanged',
        () => {
          window.clearTimeout(timer);
          finish();
        },
        { once: true }
      );
    });
    voices = synth.getVoices();
  }

  const best = pickBestArabicVoice(voices);
  return {
    supported: true,
    hasArabicVoice: Boolean(best),
    voiceName: best?.name || null,
  };
}

export class ArabicSpeechSegmentPlayer {
  private segments: MicroAudioSegment[] = [];
  private currentIndex = 0;
  private rate = 1.0;
  private runToken = 0;
  private paused = false;
  private voice: SpeechSynthesisVoice | null = null;
  private callbacks: SpeechCallbacks;

  constructor(callbacks: SpeechCallbacks) {
    this.callbacks = callbacks;
  }

  async init(): Promise<ArabicVoiceStatus> {
    const status = await detectArabicVoice();
    const synth = getSpeechSynthesisSafe();
    if (synth && status.hasArabicVoice) {
      this.voice = pickBestArabicVoice(synth.getVoices());
    }
    return status;
  }

  setRate(rate: number): void {
    this.rate = Math.max(0.75, Math.min(1.5, rate));
  }

  playSegments(segments: MicroAudioSegment[], startIndex = 0): void {
    const synth = getSpeechSynthesisSafe();
    if (!synth || segments.length === 0) {
      this.callbacks.onError('الصوت غير مدعوم على هذا المتصفح.');
      return;
    }

    this.stop();
    this.segments = segments;
    this.currentIndex = Math.max(0, Math.min(startIndex, segments.length - 1));
    this.paused = false;
    this.runToken += 1;
    const token = this.runToken;

    if (!this.voice) {
      this.voice = pickBestArabicVoice(synth.getVoices());
    }

    this.speakCurrent(token);
  }

  private speakCurrent(token: number): void {
    const synth = getSpeechSynthesisSafe();
    if (!synth || token !== this.runToken || this.paused) return;

    if (this.currentIndex >= this.segments.length) {
      this.callbacks.onComplete();
      return;
    }

    const seg = this.segments[this.currentIndex];
    this.callbacks.onSegmentChange(this.currentIndex);

    const utter = new SpeechSynthesisUtterance(seg.spokenArabicText);
    utter.lang = this.voice?.lang || 'ar-IQ';
    if (this.voice) utter.voice = this.voice;
    utter.rate = this.rate;
    utter.pitch = 1.0;

    utter.onend = () => {
      if (token !== this.runToken || this.paused) return;
      this.currentIndex += 1;
      if (this.currentIndex >= this.segments.length) {
        this.callbacks.onComplete();
      } else {
        this.speakCurrent(token);
      }
    };

    utter.onerror = (ev) => {
      if (token !== this.runToken) return;
      // Ignore expected cancel/interrupted events triggered by user pause/stop
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      this.callbacks.onError('تعذر تشغيل الصوت العربي على هذا الجهاز.');
    };

    try {
      synth.speak(utter);
    } catch {
      this.callbacks.onError('تعذر بدء قراءة النص الصوتي.');
    }
  }

  pause(): void {
    const synth = getSpeechSynthesisSafe();
    this.paused = true;
    this.runToken += 1;
    try {
      synth?.cancel();
    } catch {
      // ignore Safari quirks
    }
  }

  resume(): void {
    if (this.segments.length === 0) return;
    this.paused = false;
    this.runToken += 1;
    this.speakCurrent(this.runToken);
  }

  stop(): void {
    const synth = getSpeechSynthesisSafe();
    this.paused = false;
    this.runToken += 1;
    this.currentIndex = 0;
    try {
      synth?.cancel();
    } catch {
      // ignore Safari quirks
    }
  }
}
