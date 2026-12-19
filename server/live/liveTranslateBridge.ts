import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { adminAuth, adminDb } from '../lib/firebaseAdmin';
import { verifySupabaseAccessToken } from '../lib/supabaseAdmin';

export const LIVE_TRANSLATE_MODEL = 'gemini-4-live-translate';

// Dedicated module-scope v1beta Live API client (required by @google/genai 3.x for BidiGenerateContent)
const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
export const liveAi = apiKey
  ? new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

export const SUPPORTED_TRANSLATION_LANGUAGES = [
  { code: 'ar', labelAr: 'العربية', labelNative: 'العربية' },
  { code: 'en', labelAr: 'الإنجليزية', labelNative: 'English' },
  { code: 'fr', labelAr: 'الفرنسية', labelNative: 'Français' },
  { code: 'ku', labelAr: 'الكردية', labelNative: 'کوردی' },
  { code: 'tr', labelAr: 'التركية', labelNative: 'Türkçe' },
  { code: 'de', labelAr: 'الألمانية', labelNative: 'Deutsch' },
  { code: 'es', labelAr: 'الإسبانية', labelNative: 'Español' },
  { code: 'fa', labelAr: 'الفارسية', labelNative: 'فارسی' },
  { code: 'ru', labelAr: 'الروسية', labelNative: 'Русский' },
  { code: 'zh', labelAr: 'الصينية', labelNative: '中文' },
  { code: 'ja', labelAr: 'اليابانية', labelNative: '日本語' },
  { code: 'ko', labelAr: 'الكورية', labelNative: '한국어' },
] as const;

export const PRESET_VOICE_OPTIONS = [
  { id: 'mirror', labelAr: 'محاكاة نبرة المتحدث (تلقائي)' },
  { id: 'Kore', labelAr: 'Kore (صوت نسائي واضح)' },
  { id: 'Zephyr', labelAr: 'Zephyr (صوت متوازن هادئ)' },
  { id: 'Puck', labelAr: 'Puck (صوت حيوي)' },
  { id: 'Charon', labelAr: 'Charon (صوت رجالي عميق)' },
  { id: 'Fenrir', labelAr: 'Fenrir (صوت قوي)' },
] as const;

const ALLOWED_LANG_CODES = new Set<string>(SUPPORTED_TRANSLATION_LANGUAGES.map((l) => l.code));
const ALLOWED_VOICE_NAMES = new Set<string>(
  PRESET_VOICE_OPTIONS.filter((v) => v.id !== 'mirror').map((v) => v.id)
);

async function verifyUpgradeToken(token: string): Promise<{ uid: string; role: string } | null> {
  if (!token) return null;

  if (adminAuth && adminDb) {
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const roleDoc = await adminDb.collection('userRoles').doc(decoded.uid).get().catch(() => null);
      let role = roleDoc?.exists ? String(roleDoc.data()?.role || '') : '';
      if (!role && String(decoded.email || '').toLowerCase() === 'mohsenhasan96@gmail.com' && decoded.email_verified) {
        role = 'super_admin';
      }
      if (role) {
        return { uid: decoded.uid, role };
      }
    } catch {
      // Fall through to Supabase verification
    }
  }

  try {
    const sb = await verifySupabaseAccessToken(token);
    if (sb) {
      return { uid: sb.user.id, role: sb.role };
    }
  } catch {
    // ignore
  }

  return null;
}

function sendJsonSafe(ws: WebSocket, payload: Record<string, any>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function rejectUpgrade(socket: Duplex, statusCode: number, message: string) {
  try {
    socket.write(`HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\n\r\n`);
  } catch {
    // ignore
  }
  socket.destroy();
}

export function attachLiveTranslateWss(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      const host = req.headers.host || 'localhost:3000';
      const parsedUrl = new URL(req.url || '/', `http://${host}`);

      // Only intercept our dedicated live-translate WebSocket endpoint
      if (parsedUrl.pathname !== '/ws/live-translate') {
        return;
      }

      const token = parsedUrl.searchParams.get('token') || '';
      const targetLang = String(parsedUrl.searchParams.get('targetLang') || 'en').trim().toLowerCase();
      const voiceParam = String(parsedUrl.searchParams.get('voice') || 'mirror').trim();
      const echoTarget = parsedUrl.searchParams.get('echo') === 'true';

      const caller = await verifyUpgradeToken(token);
      if (!caller) {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      if (!liveAi) {
        rejectUpgrade(socket, 503, 'Service Unavailable');
        return;
      }

      const safeTargetLang = ALLOWED_LANG_CODES.has(targetLang) ? targetLang : 'en';
      const safeVoice = ALLOWED_VOICE_NAMES.has(voiceParam) ? voiceParam : null;

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        wss.emit('connection', clientWs, req, {
          uid: caller.uid,
          targetLang: safeTargetLang,
          voiceName: safeVoice,
          echoTargetLanguage: echoTarget,
        });
      });
    } catch (err) {
      console.error('[LiveTranslate Upgrade Error]:', err);
      rejectUpgrade(socket, 500, 'Internal Server Error');
    }
  });

  wss.on(
    'connection',
    async (
      clientWs: WebSocket,
      _req: IncomingMessage,
      sessionParams: {
        uid: string;
        targetLang: string;
        voiceName: string | null;
        echoTargetLanguage: boolean;
      }
    ) => {
      if (!liveAi) {
        sendJsonSafe(clientWs, {
          type: 'error',
          error: 'خدمة الترجمة الصوتية غير مهيأة حالياً لعدم توفر مفتاح الخادم.',
        });
        clientWs.close(1011, 'Gemini not configured');
        return;
      }

      let geminiSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
      let isClosed = false;

      const closeGemini = () => {
        if (geminiSession) {
          try {
            geminiSession.close();
          } catch {
            // ignore
          }
          geminiSession = null;
        }
      };

      try {
        const config: Record<string, any> = {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: sessionParams.targetLang,
            echoTargetLanguage: sessionParams.echoTargetLanguage,
          },
        };

        // Omit speechConfig to mirror speaker's voice, or set validated preset voice
        if (sessionParams.voiceName) {
          config.speechConfig = {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: sessionParams.voiceName },
            },
          };
        }

        geminiSession = await liveAi.live.connect({
          model: LIVE_TRANSLATE_MODEL,
          config,
          callbacks: {
            onopen: () => {
              sendJsonSafe(clientWs, {
                type: 'ready',
                targetLang: sessionParams.targetLang,
                voice: sessionParams.voiceName || 'mirror',
                model: LIVE_TRANSLATE_MODEL,
              });
            },
            onmessage: (message: LiveServerMessage) => {
              if (isClosed) return;
              const content = message.serverContent;

              if (content?.inputTranscription?.text) {
                sendJsonSafe(clientWs, {
                  type: 'inputTranscript',
                  inputTranscript: content.inputTranscription.text,
                });
              }

              if (content?.outputTranscription?.text) {
                sendJsonSafe(clientWs, {
                  type: 'outputTranscript',
                  outputTranscript: content.outputTranscription.text,
                });
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJsonSafe(clientWs, {
                    type: 'audio',
                    audio: part.inlineData.data,
                  });
                }
              }

              if (content?.interrupted) {
                sendJsonSafe(clientWs, { type: 'interrupted', interrupted: true });
              }

              if (content?.turnComplete) {
                sendJsonSafe(clientWs, { type: 'turnComplete', turnComplete: true });
              }
            },
            onerror: (err: any) => {
              console.error('[LiveTranslate Gemini Error]:', err);
              sendJsonSafe(clientWs, {
                type: 'error',
                error: err?.message || 'حدث خطأ أثناء الاتصال بخدمة الترجمة الفورية.',
              });
            },
            onclose: (ev: any) => {
              if (!isClosed) {
                sendJsonSafe(clientWs, {
                  type: 'closed',
                  reason: ev?.reason || 'انتهت جلسة الترجمة الفورية.',
                });
                clientWs.close();
              }
            },
          },
        });
      } catch (err: any) {
        console.error('[LiveTranslate Connect Failed]:', err);
        sendJsonSafe(clientWs, {
          type: 'error',
          error: err?.message || 'تعذر بدء جلسة الترجمة الصوتية الفورية.',
        });
        clientWs.close(1011, 'Connect failed');
        return;
      }

      clientWs.on('message', (raw) => {
        if (isClosed || !geminiSession) return;
        try {
          const msg = JSON.parse(raw.toString());
          if (typeof msg?.audio === 'string' && msg.audio.length > 0) {
            geminiSession.sendRealtimeInput({
              audio: {
                data: msg.audio,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (msg?.type === 'audioStreamEnd') {
            geminiSession.sendRealtimeInput({ audioStreamEnd: true });
          }
        } catch (err) {
          console.warn('[LiveTranslate Client Message Error]:', err);
        }
      });

      clientWs.on('close', () => {
        isClosed = true;
        closeGemini();
      });

      clientWs.on('error', () => {
        isClosed = true;
        closeGemini();
      });
    }
  );

  return wss;
}
