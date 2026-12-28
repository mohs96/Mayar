import express, { Response } from 'express';
import { Type } from '@google/genai';
import { generateContentWithAutoDiscovery } from '../lib/geminiClient';
import {
  authenticatePlatformUser,
  type PlatformAuthenticatedRequest,
} from '../middleware/platformAuth';
import { addDaysIso, diffDaysIso, getIraqDateIso } from '../lib/studyOsEngine';
import { loadStudyOsState, saveStudyOsState } from '../lib/studyOsStore';
import type {
  FocusPresetId,
  FocusStatsState,
  MicroAudioScriptRequest,
  MicroAudioScriptResponse,
  MicroAudioSegment,
} from '../../shared/focusOfflineTypes';
import type { StoredStudyOsState } from '../../shared/studyOsTypes';

export const focusAndAudioRouter = express.Router();

focusAndAudioRouter.use(authenticatePlatformUser);

const MAX_CACHE_ENTRIES = 300;
const microScriptCache = new Map<string, MicroAudioScriptResponse>();

const VALID_PRESETS = new Set<FocusPresetId>(['sprint_15', 'pomodoro_25', 'deep_45']);
const VALID_TARGET_TYPES = new Set<MicroAudioScriptRequest['targetType']>([
  'exercise',
  'chunk',
  'mistake',
]);

function setLruCache(key: string, value: MicroAudioScriptResponse): void {
  if (microScriptCache.has(key)) {
    microScriptCache.delete(key);
  }
  microScriptCache.set(key, value);
  if (microScriptCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = microScriptCache.keys().next().value;
    if (oldestKey) microScriptCache.delete(oldestKey);
  }
}

function defaultFocusStats(todayIso: string): FocusStatsState {
  return {
    totalFocusMinutes: 0,
    completedSessions: 0,
    todayDateIso: todayIso,
    todayFocusMinutes: 0,
    recentDays: [],
  };
}

function normalizeFocusStatsForToday(
  raw: FocusStatsState | undefined,
  todayIso: string
): FocusStatsState {
  if (!raw) return defaultFocusStats(todayIso);
  const recentDays = Array.isArray(raw.recentDays)
    ? raw.recentDays
        .filter((d) => d && typeof d.dateIso === 'string' && d.dateIso.length >= 10)
        .map((d) => ({
          dateIso: d.dateIso.slice(0, 10),
          minutes: Math.max(0, Math.round(Number(d.minutes) || 0)),
        }))
        .sort((a, b) => a.dateIso.localeCompare(b.dateIso))
        .slice(-14)
    : [];
  const todayBucket = recentDays.find((d) => d.dateIso === todayIso);
  return {
    totalFocusMinutes: Math.max(0, Math.round(Number(raw.totalFocusMinutes) || 0)),
    completedSessions: Math.max(0, Math.round(Number(raw.completedSessions) || 0)),
    todayDateIso: todayIso,
    todayFocusMinutes: todayBucket
      ? todayBucket.minutes
      : raw.todayDateIso === todayIso
      ? Math.max(0, Math.round(Number(raw.todayFocusMinutes) || 0))
      : 0,
    recentDays,
  };
}

/**
 * Defensive post-sanitizer guaranteeing ZERO raw LaTeX backslashes, braces,
 * dollar signs, carets, or underscores remain in spoken Arabic TTS text.
 */
function sanitizeSpokenArabicText(raw: string): string {
  let text = String(raw || '');
  // Convert common LaTeX constructs if any slipped through
  text = text.replace(/\\frac\s*\{([^}]*)\}\s*\{([^}]*)\}/g, ' $1 على $2 ');
  text = text.replace(/\\sqrt\s*\{([^}]*)\}/g, ' الجذر التربيعي لـ $1 ');
  text = text.replace(/\\pi\b/g, ' باي ');
  text = text.replace(/\\theta\b/g, ' ثيتا ');
  text = text.replace(/\\alpha\b/g, ' ألفا ');
  text = text.replace(/\\beta\b/g, ' بيتا ');
  text = text.replace(/\\int\b/g, ' تكامل ');
  text = text.replace(/\\sum\b/g, ' مجموع ');
  text = text.replace(/\\infty\b/g, ' ما لا نهاية ');
  text = text.replace(/\\pm\b/g, ' زائد أو ناقص ');
  text = text.replace(/\\times\b|\\cdot\b/g, ' في ');
  text = text.replace(/\\div\b/g, ' تقسيم ');
  text = text.replace(/\\neq\b/g, ' لا يساوي ');
  text = text.replace(/\\leq\b/g, ' أصغر أو يساوي ');
  text = text.replace(/\\geq\b/g, ' أكبر أو يساوي ');
  text = text.replace(/\^2\b/g, ' تربيع ');
  text = text.replace(/\^3\b/g, ' تكعيب ');
  text = text.replace(/\^\{([^}]*)\}/g, ' أس $1 ');
  text = text.replace(/\^([a-zA-Z0-9+-]+)/g, ' أس $1 ');
  // Strip remaining raw LaTeX delimiters/backslashes/braces/underscores
  text = text.replace(/\\[a-zA-Z]+/g, ' ');
  text = text.replace(/[\$\\{}^_`]/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/**
 * POST /api/student/focus-audio/micro-script
 * Generates a 60–90s pure spoken-Arabic math micro-explanation with separate KaTeX visual cues.
 */
focusAndAudioRouter.post('/micro-script', async (req: PlatformAuthenticatedRequest, res: Response) => {
  try {
    const body = (req.body || {}) as Partial<MicroAudioScriptRequest>;
    const targetType = body.targetType;
    const targetId = String(body.targetId || '').trim();
    const title = String(body.title || '').trim().slice(0, 160);
    const statementOrContent = String(body.statementOrContent || '').trim();
    const solutionSummary = body.solutionSummary ? String(body.solutionSummary).trim().slice(0, 1500) : '';
    const commonMistake = body.commonMistake ? String(body.commonMistake).trim().slice(0, 600) : '';
    const lessonTitle = body.lessonTitle ? String(body.lessonTitle).trim().slice(0, 120) : '';

    if (!targetType || !VALID_TARGET_TYPES.has(targetType)) {
      return res.status(400).json({
        code: 'INVALID_TARGET_TYPE',
        error: 'نوع المحتوى غير صالح للشرح الصوتي.',
      });
    }
    if (!targetId || targetId.length > 160) {
      return res.status(400).json({
        code: 'INVALID_TARGET_ID',
        error: 'معرّف العنصر مطلوب ومحدود الطول.',
      });
    }
    if (!statementOrContent || statementOrContent.length > 8000) {
      return res.status(400).json({
        code: 'INVALID_CONTENT',
        error: 'نص السؤال أو الشرح مطلوب ويجب ألا يتجاوز 8000 حرف.',
      });
    }

    const cacheKey = `${targetType}:${targetId}`;
    const cached = microScriptCache.get(cacheKey);
    if (cached) {
      // Refresh LRU position
      setLruCache(cacheKey, cached);
      return res.json({ ...cached, cached: true });
    }

    const systemPrompt = [
      'أنت أستاذ رياضيات عراقي دافئ ومُتقن للسادس العلمي، تقدّم شرحاً صوتياً مصغّراً مدته 60 إلى 90 ثانية (110 إلى 175 كلمة عربية إجمالاً) موزّعة على 4 مقاطع قصيرة واضحة.',
      'قاعدة حاسمة للنص المنطوق (spokenArabicText): يجب أن يكون عربية طبيعية منطوقة 100% خالية تماماً من أي رموز LaTeX أو شَرطات مائلة أو أقواس معقوفة أو علامات دولار أو أسس أو شَرطات سفلية (ممنوع تماماً: $, \\frac, \\sqrt, ^, _, {, }).',
      'حوّل جميع المعادلات داخل spokenArabicText إلى كلام عربي طبيعي: مثال x^2 تصبح "إكس تربيع"، \\sqrt{x} تصبح "الجذر التربيعي لإكس"، a+bi تصبح "إي زائداً بي آي"، \\frac{\\pi}{3} تصبح "باي على ثلاثة"، i^2 تصبح "آي تربيع".',
      'ضع المعادلة الرياضية الدقيقة والنظيفة فقط في حقل mathLatex (إن وُجدت)، بدون علامات $$ خارجية.',
      'رتّب المقاطع كالتالي: (1) الفكرة الأساسية بلمحة، (2) مفتاح البداية والخطوة الأهم، (3) الفخ الوزاري الذي يجب تجنبه، (4) خلاصة سريعة للذاكرة.',
      'أعد JSON مطابقاً للمخطط المطلوب فقط.',
    ].join('\n');

    const userPrompt = [
      `النوع: ${targetType === 'exercise' ? 'تمرين رياضيات' : targetType === 'mistake' ? 'خطأ شائع' : 'فكرة درس'}`,
      lessonTitle ? `الدرس: ${lessonTitle}` : '',
      title ? `العنوان: ${title}` : '',
      `المحتوى:\n${statementOrContent.slice(0, 3500)}`,
      solutionSummary ? `ملخص الحل الموثّق:\n${solutionSummary}` : '',
      commonMistake ? `الخطأ الشائع / التنبيه:\n${commonMistake}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const { response } = await generateContentWithAutoDiscovery(
      () => ({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n---\n\n${userPrompt}` }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              titleAr: { type: Type.STRING },
              estimatedSeconds: { type: Type.INTEGER },
              spokenSegments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.INTEGER },
                    spokenArabicText: { type: Type.STRING },
                    visualCueAr: { type: Type.STRING },
                    mathLatex: { type: Type.STRING },
                  },
                  required: ['id', 'spokenArabicText', 'visualCueAr'],
                },
              },
              takeawayAr: { type: Type.STRING },
            },
            required: ['titleAr', 'estimatedSeconds', 'spokenSegments', 'takeawayAr'],
          },
        },
      }),
      { contextLabel: 'MicroAudioScript', timeoutMs: 25000 }
    );

    const rawText = typeof response?.text === 'string' ? response.text : '';
    if (!rawText) {
      return res.status(502).json({
        code: 'EMPTY_AI_RESPONSE',
        error: 'لم يُرجع محرّك الذكاء الاصطناعي نص الشرح الصوتي، يرجى إعادة المحاولة.',
      });
    }

    const parsed = JSON.parse(rawText);
    const rawSegments = Array.isArray(parsed?.spokenSegments) ? parsed.spokenSegments : [];
    const cleanedSegments: MicroAudioSegment[] = rawSegments
      .slice(0, 5)
      .map((seg: any, idx: number) => {
        const cleanMath =
          seg?.mathLatex && String(seg.mathLatex).trim()
            ? String(seg.mathLatex).trim().replace(/^\$+|\$+$/g, '').slice(0, 260)
            : null;
        return {
          id: idx + 1,
          spokenArabicText: sanitizeSpokenArabicText(String(seg?.spokenArabicText || '')),
          visualCueAr: String(seg?.visualCueAr || `الخطوة ${idx + 1}`).trim().slice(0, 120),
          mathLatex: cleanMath,
        };
      })
      .filter((s: MicroAudioSegment) => s.spokenArabicText.length > 0);

    if (cleanedSegments.length === 0) {
      return res.status(502).json({
        code: 'INVALID_SCRIPT_SEGMENTS',
        error: 'تعذر تكوين مقاطع شرح صوتي واضحة لهذا السؤال.',
      });
    }

    const est = Number(parsed?.estimatedSeconds);
    const totalWords = cleanedSegments.reduce(
      (sum, s) => sum + s.spokenArabicText.split(/\s+/).filter(Boolean).length,
      0
    );
    const computedSeconds = Math.max(45, Math.min(110, Math.round((totalWords / 115) * 60)));

    const result: MicroAudioScriptResponse = {
      targetId,
      titleAr: String(parsed?.titleAr || title || lessonTitle || 'شرح الفكرة بـ 60 ثانية')
        .trim()
        .slice(0, 120),
      estimatedSeconds: Number.isFinite(est) && est >= 35 && est <= 120 ? Math.round(est) : computedSeconds,
      spokenSegments: cleanedSegments,
      takeawayAr: sanitizeSpokenArabicText(String(parsed?.takeawayAr || cleanedSegments[cleanedSegments.length - 1].spokenArabicText)).slice(0, 220),
      cached: false,
    };

    setLruCache(cacheKey, result);
    return res.json(result);
  } catch (err: any) {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({
      code: err?.code || 'MICRO_AUDIO_FAILED',
      error:
        status === 429
          ? 'تم الوصول للحد المؤقت لطلبات الشرح الصوتي — جرّب بعد قليل.'
          : 'تعذر توليد الشرح الصوتي الآن، يرجى المحاولة مجدداً.',
      detail: err?.message ? String(err.message).slice(0, 180) : undefined,
    });
  }
});

/**
 * GET /api/student/focus-audio/focus-stats
 */
focusAndAudioRouter.get('/focus-stats', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);
    const stats = normalizeFocusStatsForToday(loaded.state?.focusStats, todayIso);
    return res.json({ ok: true, focusStats: stats });
  } catch (err: any) {
    return res.status(500).json({
      code: 'FOCUS_STATS_READ_FAILED',
      error: 'تعذر قراءة إحصائيات جلسات التركيز.',
      detail: err?.message,
    });
  }
});

/**
 * POST /api/student/focus-audio/log-focus
 */
focusAndAudioRouter.post('/log-focus', async (req: PlatformAuthenticatedRequest, res: Response) => {
  const user = req.platformUser!;
  try {
    const minutes = Number(req.body?.minutes);
    const presetId = String(req.body?.presetId || 'pomodoro_25') as FocusPresetId;

    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) {
      return res.status(400).json({
        code: 'INVALID_FOCUS_MINUTES',
        error: 'مدة جلسة التركيز يجب أن تكون عدداً صحيحاً بين 5 و 180 دقيقة.',
      });
    }
    if (!VALID_PRESETS.has(presetId)) {
      return res.status(400).json({
        code: 'INVALID_PRESET',
        error: 'نوع مؤقت التركيز غير صالح.',
      });
    }

    const todayIso = getIraqDateIso();
    const loaded = await loadStudyOsState(user);

    const existing: StoredStudyOsState = loaded.state || {
      version: 1,
      profile: {
        textbookId: '',
        studentTrack: 'regular',
        dailyMinutes: 45,
        examDateIso: addDaysIso(todayIso, 120),
        onboardingCompleted: false,
        diagnosticCompletedAt: null,
        lastActiveDateIso: todayIso,
        streakDays: 1,
      },
      masteryByUnit: {},
      dailyMissionDateIso: null,
      dailyMissionTasks: [],
      totalPracticeSignals: 0,
      updatedAtIso: new Date().toISOString(),
    };

    const stats = normalizeFocusStatsForToday(existing.focusStats, todayIso);
    stats.totalFocusMinutes += minutes;
    stats.completedSessions += 1;
    stats.todayDateIso = todayIso;
    stats.todayFocusMinutes += minutes;

    const existingDay = stats.recentDays.find((d) => d.dateIso === todayIso);
    if (existingDay) {
      existingDay.minutes += minutes;
    } else {
      stats.recentDays.push({ dateIso: todayIso, minutes });
    }
    stats.recentDays = stats.recentDays
      .sort((a, b) => a.dateIso.localeCompare(b.dateIso))
      .slice(-14);

    // Update daily streak consistently
    const prevActive = existing.profile.lastActiveDateIso;
    if (prevActive !== todayIso) {
      const gap = prevActive ? diffDaysIso(prevActive, todayIso) : 1;
      existing.profile.streakDays = gap === 1 ? (existing.profile.streakDays || 0) + 1 : 1;
      existing.profile.lastActiveDateIso = todayIso;
    }

    const nextState: StoredStudyOsState = {
      ...existing,
      focusStats: stats,
      updatedAtIso: new Date().toISOString(),
    };

    const saved = await saveStudyOsState(user, nextState);
    return res.json({
      ok: true,
      focusStats: normalizeFocusStatsForToday(saved.state.focusStats, todayIso),
    });
  } catch (err: any) {
    return res.status(500).json({
      code: 'LOG_FOCUS_FAILED',
      error: 'تعذر تسجيل جلسة التركيز حالياً.',
      detail: err?.message,
    });
  }
});
