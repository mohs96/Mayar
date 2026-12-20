import { auth } from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { getSupabaseClient } from '../lib/supabase/client';

export interface LiveTranslateLanguage {
  code: string;
  labelAr: string;
  nativeLabel: string;
}

export interface LiveTranslateVoice {
  id: string;
  labelAr: string;
  descriptionAr: string;
}

export interface LiveTranslateOptionsResponse {
  configured: boolean;
  wsSupported?: boolean;
  wsUrl?: string;
  model: string;
  languages: LiveTranslateLanguage[];
  voices: LiveTranslateVoice[];
}

export type LiveTranslateStatus = 'idle' | 'connecting' | 'active' | 'error' | 'closed';

export interface LiveTranslateSessionConfig {
  targetLang: string;
  voice: string;
  echoTargetLanguage: boolean;
  wsUrl?: string;
}

export interface LiveTranslateCallbacks {
  onStatusChange?: (status: LiveTranslateStatus, errorMessage?: string) => void;
  onReady?: (meta: {
    model: string;
    targetLang: string;
    voice: string;
    echoTargetLanguage: boolean;
  }) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onTurnComplete?: () => void;
  onInterrupted?: () => void;
  onMicLevel?: (level: number) => void;
  onOutputLevel?: (level: number) => void;
}

export const DEFAULT_TRANSLATION_LANGUAGES: LiveTranslateLanguage[] = [
  { code: 'ar', labelAr: 'العربية', nativeLabel: 'العربية' },
  { code: 'en', labelAr: 'الإنجليزية', nativeLabel: 'English' },
  { code: 'fr', labelAr: 'الفرنسية', nativeLabel: 'Français' },
  { code: 'ku', labelAr: 'الكردية', nativeLabel: 'کوردی' },
  { code: 'tr', labelAr: 'التركية', nativeLabel: 'Türkçe' },
  { code: 'de', labelAr: 'الألمانية', nativeLabel: 'Deutsch' },
  { code: 'es', labelAr: 'الإسبانية', nativeLabel: 'Español' },
  { code: 'fa', labelAr: 'الفارسية', nativeLabel: 'فارسی' },
  { code: 'ru', labelAr: 'الروسية', nativeLabel: 'Русский' },
  { code: 'zh', labelAr: 'الصينية', nativeLabel: '中文' },
  { code: 'ja', labelAr: 'اليابانية', nativeLabel: '日本語' },
  { code: 'ko', labelAr: 'الكورية', nativeLabel: '한국어' },
];

export const DEFAULT_VOICE_OPTIONS: LiveTranslateVoice[] = [
  {
    id: 'mirror',
    labelAr: 'محاكاة صوت المتحدث',
    descriptionAr: 'نبرة طبيعية قريبة من صوت المتحدث الأصلي',
  },
  { id: 'Kore', labelAr: 'صوت Kore', descriptionAr: 'نبرة واضحة وهادئة' },
  { id: 'Zephyr', labelAr: 'صوت Zephyr', descriptionAr: 'نبرة سلسة ومتزنة' },
  { id: 'Puck', labelAr: 'صوت Puck', descriptionAr: 'نبرة حيوية وسريعة الاستجابة' },
  { id: 'Charon', labelAr: 'صوت Charon', descriptionAr: 'نبرة عميقة ورصينة' },
  { id: 'Fenrir', labelAr: 'صوت Fenrir', descriptionAr: 'نبرة قوية وواضحة' },
];

export async function getLiveAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) return token;
    } catch {
      // Fall through to Supabase fallback if configured
    }
  }

  try {
    const supabase = getSupabaseClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        return data.session.access_token;
      }
    }
  } catch {
    // Ignore fallback error
  }

  throw new Error('يجب تسجيل الدخول أولاً لبدء جلسة الترجمة الصوتية الفورية.');
}

export async function fetchLiveTranslateOptions(): Promise<LiveTranslateOptionsResponse> {
  const headers = await getAuthHeaders();
  if (!headers.Authorization) {
    try {
      const token = await getLiveAuthToken();
      headers.Authorization = `Bearer ${token}`;
    } catch {
      // Server will respond with 401 if still missing
    }
  }

  const response = await fetch('/api/live-translate/options', {
    method: 'GET',
    headers,
  });

  const data = await parseJsonResponse<LiveTranslateOptionsResponse & { error?: string }>(response);
  if (!response.ok) {
    throw new Error(data?.error || 'تعذر تحميل إعدادات الترجمة الصوتية الفورية.');
  }
  return data;
}

/**
 * Resamples Float32 PCM audio from arbitrary hardware sampleRate down/up to 16000 Hz.
 */
export function resampleTo16kHz(samples: Float32Array, sourceRate: number): Float32Array {
  const targetRate = 16000;
  if (!sourceRate || sourceRate === targetRate || samples.length === 0) {
    return samples;
  }

  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const output = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, samples.length - 1);
    const frac = srcIndex - low;
    output[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }

  return output;
}

/**
 * Converts normalized Float32 [-1, 1] mono samples into 16-bit little-endian PCM Base64.
 */
export function float32ToPcm16Base64(float32Samples: Float32Array): string {
  const byteLength = float32Samples.length * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  for (let i = 0; i < float32Samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32Samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, int16, true);
  }

  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes 24 kHz 16-bit little-endian Base64 PCM returned by Gemini Live into an AudioBuffer.
 * Never invokes decodeAudioData because raw PCM has no container header.
 */
export function base64Pcm24kToAudioBuffer(
  audioCtx: AudioContext,
  base64Pcm: string
): { audioBuffer: AudioBuffer; rms: number } {
  const binary = atob(base64Pcm);
  const byteLen = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const sampleCount = Math.floor(byteLen / 2);
  const audioBuffer = audioCtx.createBuffer(1, Math.max(1, sampleCount), 24000);
  const channel = audioBuffer.getChannelData(0);
  const view = new DataView(bytes.buffer);

  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(i * 2, true) / 32768;
    channel[i] = sample;
    sumSq += sample * sample;
  }

  const rms = sampleCount > 0 ? Math.min(1, Math.sqrt(sumSq / sampleCount) * 2.5) : 0;
  return { audioBuffer, rms };
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length) * 3.2);
}

function getAudioContextConstructor(): typeof AudioContext {
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    throw new Error('متصفحك لا يدعم واجهة الصوت (Web Audio API) اللازمة للترجمة الفورية.');
  }
  return Ctor;
}

export class LiveTranslateSessionController {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silenceGainNode: GainNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isMicMuted = false;
  private isSpeakerMuted = false;
  private status: LiveTranslateStatus = 'idle';
  private callbacks: LiveTranslateCallbacks;

  constructor(callbacks: LiveTranslateCallbacks) {
    this.callbacks = callbacks;
  }

  setCallbacks(callbacks: LiveTranslateCallbacks): void {
    this.callbacks = callbacks;
  }

  setMicMuted(muted: boolean): void {
    this.isMicMuted = muted;
    if (muted) {
      this.callbacks.onMicLevel?.(0);
    }
  }

  setSpeakerMuted(muted: boolean): void {
    this.isSpeakerMuted = muted;
    if (this.outputGain && this.outputCtx) {
      this.outputGain.gain.setValueAtTime(muted ? 0 : 1, this.outputCtx.currentTime);
    }
    if (muted) {
      this.callbacks.onOutputLevel?.(0);
    }
  }

  private emitStatus(status: LiveTranslateStatus, errorMessage?: string): void {
    this.status = status;
    this.callbacks.onStatusChange?.(status, errorMessage);
  }

  async start(config: LiveTranslateSessionConfig): Promise<void> {
    if (this.status === 'connecting' || this.status === 'active') {
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'المتصفح لا يدعم الوصول إلى الميكروفون أو الصفحة غير مفتوحة عبر HTTPS.';
      this.emitStatus('error', msg);
      throw new Error(msg);
    }

    this.emitStatus('connecting');

    try {
      const token = await getLiveAuthToken();
      const AudioCtx = getAudioContextConstructor();

      // Separate input (16 kHz) and output (24 kHz) AudioContexts created synchronously within user gesture
      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      this.outputGain = this.outputCtx.createGain();
      this.outputGain.gain.value = this.isSpeakerMuted ? 0 : 1;
      this.outputGain.connect(this.outputCtx.destination);
      this.nextStartTime = 0;

      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume();
      }

      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (micErr: unknown) {
        const name = (micErr as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw new Error('تم رفض صلاحية استخدام الميكروفون. يرجى السماح للموقع بالوصول للميكروفون من إعدادات المتصفح.');
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          throw new Error('لم يتم العثور على ميكروفون متصل بهذا الجهاز.');
        }
        throw new Error('تعذر تشغيل الميكروفون. تأكد من عدم استخدامه في تطبيق آخر.');
      }

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        token,
        targetLang: config.targetLang,
        voice: config.voice || 'mirror',
        echo: config.echoTargetLanguage ? 'true' : 'false',
      });
      const baseWsUrl = config.wsUrl
        ? config.wsUrl.replace(/\/+$/, '')
        : `${wsProtocol}//${window.location.host}/ws/live-translate`;
      const wsUrl = `${baseWsUrl}?${params.toString()}`;

      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        this.ws = ws;
        let settled = false;

        const failEarly = (message: string) => {
          if (!settled) {
            settled = true;
            reject(new Error(message));
          }
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(String(event.data || '{}'));
            if (payload.type === 'ready') {
              if (!settled) {
                settled = true;
                this.startAudioCapturePipeline();
                this.emitStatus('active');
                this.callbacks.onReady?.({
                  model: String(payload.model || ''),
                  targetLang: String(payload.targetLang || config.targetLang),
                  voice: String(payload.voice || config.voice),
                  echoTargetLanguage: Boolean(payload.echoTargetLanguage),
                });
                resolve();
              }
              return;
            }

            if (payload.type === 'audio' && typeof payload.data === 'string') {
              this.scheduleAudioChunk(payload.data);
              return;
            }

            if (payload.type === 'inputTranscript' && typeof payload.text === 'string') {
              this.callbacks.onInputTranscript?.(payload.text);
              return;
            }

            if (payload.type === 'outputTranscript' && typeof payload.text === 'string') {
              this.callbacks.onOutputTranscript?.(payload.text);
              return;
            }

            if (payload.type === 'interrupted') {
              this.clearPlaybackQueue();
              this.callbacks.onInterrupted?.();
              return;
            }

            if (payload.type === 'turnComplete') {
              this.callbacks.onTurnComplete?.();
              this.callbacks.onOutputLevel?.(0);
              return;
            }

            if (payload.type === 'error') {
              const msg = String(payload.message || 'حدث خطأ أثناء الاتصال بخدمة الترجمة الصوتية.');
              failEarly(msg);
              this.cleanupResources();
              this.emitStatus('error', msg);
              return;
            }

            if (payload.type === 'closed') {
              const wasActive = this.status === 'active' || this.status === 'connecting';
              this.cleanupResources();
              if (wasActive && this.status !== 'error') {
                this.emitStatus('closed', payload.reason ? String(payload.reason) : undefined);
              }
            }
          } catch {
            // Ignore malformed socket frames safely
          }
        };

        ws.onerror = () => {
          const msg = 'تعذر إنشاء اتصال مباشر مع خادم الترجمة الصوتية الفورية.';
          failEarly(msg);
          this.cleanupResources();
          this.emitStatus('error', msg);
        };

        ws.onclose = (closeEvent) => {
          const reason = closeEvent.reason || '';
          if (!settled) {
            failEarly(reason || 'انقطع اتصال الترجمة الصوتية قبل جاهزية الجلسة.');
          }
          const wasError = this.status === 'error';
          this.cleanupResources();
          if (!wasError && this.status !== 'idle') {
            this.emitStatus('closed', reason || undefined);
          }
        };
      });
    } catch (error: unknown) {
      this.cleanupResources();
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'تعذر بدء جلسة الترجمة الصوتية الفورية.';
      this.emitStatus('error', message);
      throw new Error(message);
    }
  }

  private startAudioCapturePipeline(): void {
    if (!this.inputCtx || !this.mediaStream) return;

    const source = this.inputCtx.createMediaStreamSource(this.mediaStream);
    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    this.sourceNode = source;
    this.processorNode = processor;
    this.silenceGainNode = silentGain;

    const sourceSampleRate = this.inputCtx.sampleRate;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (this.isMicMuted) {
        this.callbacks.onMicLevel?.(0);
        return;
      }

      const socket = this.ws;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        return;
      }

      const rawChannel = event.inputBuffer.getChannelData(0);
      const resampled = resampleTo16kHz(rawChannel, sourceSampleRate);
      const level = computeRmsLevel(resampled);
      this.callbacks.onMicLevel?.(level);

      const base64Audio = float32ToPcm16Base64(resampled);
      try {
        socket.send(JSON.stringify({ audio: base64Audio }));
      } catch {
        // Socket may be closing
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);
  }

  private scheduleAudioChunk(base64Pcm: string): void {
    if (!this.outputCtx || !this.outputGain) return;

    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }

    try {
      const { audioBuffer, rms } = base64Pcm24kToAudioBuffer(this.outputCtx, base64Pcm);
      if (!this.isSpeakerMuted) {
        this.callbacks.onOutputLevel?.(rms);
      }

      const source = this.outputCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.outputGain);

      const startAt = Math.max(this.outputCtx.currentTime, this.nextStartTime);
      this.nextStartTime = startAt + audioBuffer.duration;
      this.activeSources.add(source);

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.callbacks.onOutputLevel?.(0);
        }
      };

      source.start(startAt);
    } catch {
      // Ignore transient PCM chunk errors cleanly
    }
  }

  private clearPlaybackQueue(): void {
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-ended nodes
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.callbacks.onOutputLevel?.(0);
  }

  stop(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'audioStreamEnd' }));
      } catch {
        // Ignore
      }
    }
    this.cleanupResources();
    this.emitStatus('idle');
  }

  private cleanupResources(): void {
    this.clearPlaybackQueue();
    this.callbacks.onMicLevel?.(0);
    this.callbacks.onOutputLevel?.(0);

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // Ignore
      }
      this.processorNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }

    if (this.silenceGainNode) {
      try {
        this.silenceGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.silenceGainNode = null;
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      void this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      void this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
      this.outputGain = null;
    }

    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        try {
          sock.close(1000, 'Client ended live translation');
        } catch {
          // Ignore
        }
      }
    }
  }
}
