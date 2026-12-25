import crypto from 'crypto';
import express, { Response } from 'express';
import { adminDb } from '../lib/firebaseAdmin';
import {
  AuthenticatedRequest,
  authenticateFirebaseUser,
  requireRoles,
} from '../middleware/auth';
import {
  getGeminiClient,
  isGeminiConfigured,
} from '../services/aiEngine/geminiClient';
import {
  IRAQI_MATH_CHAPTERS,
  type AiExtractedTopicDraft,
  type FormulaFlashcard,
  type SolvedExampleCard,
  type SolvedExampleStep,
  type StructuredCurriculumTopic,
  type VideoTimestampItem,
  type VideoWalkthrough,
} from '../../src/lib/curriculum/iraqiMathChapters';

const COLLECTION = 'curriculum_structured_topics';
const ALLOWED_ROLES = ['admin', 'super_admin', 'teacher'];
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const curriculumStructurerRouter = express.Router();

curriculumStructurerRouter.use(
  express.json({ limit: process.env.VERCEL ? '4mb' : '18mb' })
);
curriculumStructurerRouter.use(authenticateFirebaseUser);
curriculumStructurerRouter.use(requireRoles(ALLOWED_ROLES));

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeSteps(raw: unknown): SolvedExampleStep[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 20)
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const title = cleanText(obj.title, 200) || `الخطوة ${idx + 1}`;
      const mathLatex = cleanText(obj.mathLatex, 2000);
      const whyExplanation = cleanText(obj.whyExplanation, 1500);
      if (!mathLatex && !whyExplanation) return null;
      return {
        id: cleanText(obj.id, 64) || makeId('step'),
        title,
        mathLatex,
        whyExplanation,
      };
    })
    .filter((s): s is SolvedExampleStep => Boolean(s));
}

function sanitizeSolvedExamples(raw: unknown): SolvedExampleCard[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const question = cleanText(obj.question, 3000);
      if (!question) return null;
      const ministerialYear = cleanText(obj.ministerialYear, 80) || undefined;
      const commonMistake = cleanText(obj.commonMistake, 1200) || undefined;
      const steps = sanitizeSteps(obj.steps);
      return {
        id: cleanText(obj.id, 64) || makeId('ex'),
        question,
        ...(ministerialYear ? { ministerialYear } : {}),
        steps,
        ...(commonMistake ? { commonMistake } : {}),
      };
    })
    .filter((x): x is SolvedExampleCard => Boolean(x));
}

function sanitizeFlashcards(raw: unknown): FormulaFlashcard[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 80)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const front = cleanText(obj.front, 600);
      const backLatex = cleanText(obj.backLatex, 1500);
      if (!front || !backLatex) return null;
      const example = cleanText(obj.example, 1000) || undefined;
      return {
        id: cleanText(obj.id, 64) || makeId('fc'),
        front,
        backLatex,
        ...(example ? { example } : {}),
      };
    })
    .filter((x): x is FormulaFlashcard => Boolean(x));
}

function sanitizeVideoWalkthrough(raw: unknown): VideoWalkthrough | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const url = cleanText(obj.url, 1000);
  if (!url || !isSafeHttpUrl(url)) return null;
  const title = cleanText(obj.title, 200) || undefined;
  const timestamps: VideoTimestampItem[] = Array.isArray(obj.timestamps)
    ? obj.timestamps
        .slice(0, 40)
        .map((ts) => {
          if (!ts || typeof ts !== 'object') return null;
          const tObj = ts as Record<string, unknown>;
          const time = cleanText(tObj.time, 20);
          const label = cleanText(tObj.label, 200);
          if (!time || !label) return null;
          return {
            id: cleanText(tObj.id, 64) || makeId('ts'),
            time,
            label,
          };
        })
        .filter((x): x is VideoTimestampItem => Boolean(x))
    : [];
  return {
    url,
    ...(title ? { title } : {}),
    timestamps,
  };
}

function mapDocToTopic(id: string, data: Record<string, any>): StructuredCurriculumTopic {
  const chapterMeta = IRAQI_MATH_CHAPTERS.find((c) => c.id === data.chapterId);
  return {
    id,
    chapterId: String(data.chapterId || 'chapter-1'),
    chapterTitle: String(data.chapterTitle || chapterMeta?.title || 'الفصل الدراسي'),
    title: String(data.title || 'موضوع دراسي'),
    summary: String(data.summary || ''),
    order: typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : 0,
    solvedExamples: Array.isArray(data.solvedExamples) ? data.solvedExamples : [],
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
    videoWalkthrough: data.videoWalkthrough || null,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
  };
}

curriculumStructurerRouter.get('/topics', async (req: AuthenticatedRequest, res: Response) => {
  if (!adminDb) {
    return res.status(503).json({
      error: 'قاعدة بيانات Firestore غير مهيأة حالياً على الخادم.',
    });
  }

  try {
    const chapterIdFilter = cleanText(req.query.chapterId, 60);
    const snap = chapterIdFilter
      ? await adminDb.collection(COLLECTION).where('chapterId', '==', chapterIdFilter).get()
      : await adminDb.collection(COLLECTION).get();

    const topics = snap.docs
      .map((doc) => mapDocToTopic(doc.id, doc.data() || {}))
      .sort((a, b) => {
        if (a.chapterId !== b.chapterId) return a.chapterId.localeCompare(b.chapterId);
        if (a.order !== b.order) return a.order - b.order;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });

    return res.json({
      chapters: IRAQI_MATH_CHAPTERS,
      topics,
    });
  } catch (err) {
    console.error('[CurriculumStructurer GET /topics] error:', err);
    return res.status(500).json({ error: 'تعذر تحميل هيكل المنهج والمواضيع.' });
  }
});

curriculumStructurerRouter.post('/topics', async (req: AuthenticatedRequest, res: Response) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'قاعدة بيانات Firestore غير مهيأة حالياً على الخادم.' });
  }

  const chapterId = cleanText(req.body?.chapterId, 60);
  const chapterMeta = IRAQI_MATH_CHAPTERS.find((c) => c.id === chapterId);
  if (!chapterMeta) {
    return res.status(400).json({ error: 'يرجى اختيار فصل صحيح من الفصول الستة للرياضيات.' });
  }

  const title = cleanText(req.body?.title, 200);
  if (!title) {
    return res.status(400).json({ error: 'عنوان الموضوع أو الدرس مطلوب.' });
  }

  const summary = cleanText(req.body?.summary, 1000);
  const solvedExamples = sanitizeSolvedExamples(req.body?.solvedExamples);
  const flashcards = sanitizeFlashcards(req.body?.flashcards);
  const videoWalkthrough = sanitizeVideoWalkthrough(req.body?.videoWalkthrough);

  try {
    const existingSnap = await adminDb
      .collection(COLLECTION)
      .where('chapterId', '==', chapterId)
      .get();

    const maxOrder = existingSnap.docs.reduce((max, doc) => {
      const o = Number(doc.data()?.order ?? 0);
      return Number.isFinite(o) && o > max ? o : max;
    }, -1);

    const requestedOrder =
      typeof req.body?.order === 'number' && Number.isFinite(req.body.order)
        ? Math.max(0, Math.round(req.body.order))
        : maxOrder + 1;

    const nowIso = new Date().toISOString();
    const docId = makeId('topic');
    const payload: StructuredCurriculumTopic = {
      id: docId,
      chapterId: chapterMeta.id,
      chapterTitle: chapterMeta.title,
      title,
      summary,
      order: requestedOrder,
      solvedExamples,
      flashcards,
      videoWalkthrough,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: String(req.user?.uid || ''),
    };

    await adminDb.collection(COLLECTION).doc(docId).set(payload);
    return res.status(201).json({ topic: payload });
  } catch (err) {
    console.error('[CurriculumStructurer POST /topics] error:', err);
    return res.status(500).json({ error: 'تعذر إنشاء الموضوع الجديد في المنهج.' });
  }
});

curriculumStructurerRouter.post(
  '/topics/reorder',
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'قاعدة بيانات Firestore غير مهيأة حالياً على الخادم.' });
    }

    const orderedIds: unknown = req.body?.orderedIds;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0 || orderedIds.length > 200) {
      return res.status(400).json({ error: 'قائمة ترتيب المواضيع غير صالحة.' });
    }

    const validIds = orderedIds
      .map((id) => cleanText(id, 80))
      .filter((id) => SAFE_ID_RE.test(id));

    if (validIds.length === 0) {
      return res.status(400).json({ error: 'لم يتم تمرير معرفات مواضيع صالحة.' });
    }

    try {
      const batch = adminDb.batch();
      const nowIso = new Date().toISOString();
      validIds.forEach((id, index) => {
        const ref = adminDb!.collection(COLLECTION).doc(id);
        batch.set(
          ref,
          { order: index, updatedAt: nowIso, updatedBy: String(req.user?.uid || '') },
          { merge: true }
        );
      });
      await batch.commit();
      return res.json({ ok: true, count: validIds.length });
    } catch (err) {
      console.error('[CurriculumStructurer POST /topics/reorder] error:', err);
      return res.status(500).json({ error: 'تعذر تحديث ترتيب المواضيع.' });
    }
  }
);

curriculumStructurerRouter.patch(
  '/topics/:topicId',
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'قاعدة بيانات Firestore غير مهيأة حالياً على الخادم.' });
    }

    const topicId = cleanText(req.params.topicId, 80);
    if (!SAFE_ID_RE.test(topicId)) {
      return res.status(400).json({ error: 'معرف الموضوع غير صالح.' });
    }

    try {
      const ref = adminDb.collection(COLLECTION).doc(topicId);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'الموضوع المطلوب غير موجود.' });
      }

      const patch: Record<string, any> = {
        updatedAt: new Date().toISOString(),
        updatedBy: String(req.user?.uid || ''),
      };

      if (typeof req.body?.title === 'string') {
        const title = cleanText(req.body.title, 200);
        if (!title) {
          return res.status(400).json({ error: 'عنوان الموضوع لا يمكن أن يكون فارغاً.' });
        }
        patch.title = title;
      }

      if (typeof req.body?.summary === 'string') {
        patch.summary = cleanText(req.body.summary, 1000);
      }

      if (typeof req.body?.order === 'number' && Number.isFinite(req.body.order)) {
        patch.order = Math.max(0, Math.round(req.body.order));
      }

      if (req.body?.solvedExamples !== undefined) {
        patch.solvedExamples = sanitizeSolvedExamples(req.body.solvedExamples);
      }

      if (req.body?.flashcards !== undefined) {
        patch.flashcards = sanitizeFlashcards(req.body.flashcards);
      }

      if (req.body?.videoWalkthrough !== undefined) {
        if (req.body.videoWalkthrough === null) {
          patch.videoWalkthrough = null;
        } else {
          const urlRaw = cleanText(req.body.videoWalkthrough?.url, 1000);
          if (urlRaw && !isSafeHttpUrl(urlRaw)) {
            return res.status(400).json({
              error: 'رابط الفيديو غير صالح. يرجى إدخال رابط يبدأ بـ https:// أو http://',
            });
          }
          patch.videoWalkthrough = sanitizeVideoWalkthrough(req.body.videoWalkthrough);
        }
      }

      await ref.set(patch, { merge: true });
      const updatedSnap = await ref.get();
      return res.json({ topic: mapDocToTopic(updatedSnap.id, updatedSnap.data() || {}) });
    } catch (err) {
      console.error('[CurriculumStructurer PATCH /topics/:id] error:', err);
      return res.status(500).json({ error: 'تعذر تحديث بيانات الموضوع.' });
    }
  }
);

curriculumStructurerRouter.delete(
  '/topics/:topicId',
  async (req: AuthenticatedRequest, res: Response) => {
    if (!adminDb) {
      return res.status(503).json({ error: 'قاعدة بيانات Firestore غير مهيأة حالياً على الخادم.' });
    }

    const topicId = cleanText(req.params.topicId, 80);
    if (!SAFE_ID_RE.test(topicId)) {
      return res.status(400).json({ error: 'معرف الموضوع غير صالح.' });
    }

    try {
      const ref = adminDb.collection(COLLECTION).doc(topicId);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'الموضوع المطلوب حذفه غير موجود.' });
      }
      await ref.delete();
      return res.json({ ok: true, id: topicId });
    } catch (err) {
      console.error('[CurriculumStructurer DELETE /topics/:id] error:', err);
      return res.status(500).json({ error: 'تعذر حذف الموضوع.' });
    }
  }
);

const AI_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    topics: {
      type: 'array',
      description: 'قائمة المواضيع والدروس المستخرجة والمهيكلة حسب المنهج العراقي',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'عنوان الموضوع أو الدرس باللغة العربية' },
          summary: { type: 'string', description: 'ملخص تعليمي مركز في جملة أو جملتين' },
          solvedExamples: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: {
                  type: 'string',
                  description: 'نص المسألة الرياضية باستخدام صيغة LaTeX محاطة بـ $...$ للمعادلات',
                },
                ministerialYear: {
                  type: 'string',
                  description: 'السنة أو الدور الوزاري إن وجد، مثل 2023 دور أول',
                },
                steps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string', description: 'عنوان مختصر للخطوة' },
                      mathLatex: {
                        type: 'string',
                        description: 'المعادلة الرياضية لهذه الخطوة بصيغة LaTeX (داخل $$...$$ أو $...$)',
                      },
                      whyExplanation: {
                        type: 'string',
                        description: 'تفسير واضح لسبب تنفيذ هذه الخطوة بأسلوب مبسط للطالب',
                      },
                    },
                    required: ['title', 'mathLatex', 'whyExplanation'],
                  },
                },
                commonMistake: {
                  type: 'string',
                  description: 'أكثر خطأ شائع يقع فيه الطلبة في هذه المسألة وكيف يتجنبونه',
                },
              },
              required: ['question', 'steps'],
            },
          },
          flashcards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                front: { type: 'string', description: 'السؤال أو اسم القانون على وجه البطاقة' },
                backLatex: {
                  type: 'string',
                  description: 'القانون أو القاعدة بصيغة LaTeX محاطة بـ $...$ أو $$...$$',
                },
                example: { type: 'string', description: 'مثال تطبيقي سريع على القانون' },
              },
              required: ['front', 'backLatex'],
            },
          },
        },
        required: ['title', 'summary', 'solvedExamples', 'flashcards'],
      },
    },
  },
  required: ['topics'],
} as const;

function extractInteractionText(interaction: any): string {
  const outputs = Array.isArray(interaction?.outputs) ? interaction.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const out = outputs[i];
    if (typeof out?.text === 'string' && out.text.trim()) {
      return out.text.trim();
    }
  }
  return '';
}

function parseAiDraftTopics(rawJson: string): AiExtractedTopicDraft[] {
  const trimmed = rawJson.trim();
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(withoutFences);
  const rawTopics = Array.isArray(parsed?.topics) ? parsed.topics : [];

  return rawTopics
    .slice(0, 12)
    .map((t: any): AiExtractedTopicDraft | null => {
      const title = cleanText(t?.title, 200);
      if (!title) return null;
      const summary = cleanText(t?.summary, 1000);
      const solvedExamples = sanitizeSolvedExamples(t?.solvedExamples).map(
        ({ id: _id, ...rest }) => rest
      );
      const flashcards = sanitizeFlashcards(t?.flashcards).map(
        ({ id: _id, ...rest }) => rest
      );
      return {
        title,
        summary,
        solvedExamples,
        flashcards,
      };
    })
    .filter((x: AiExtractedTopicDraft | null): x is AiExtractedTopicDraft => Boolean(x));
}

curriculumStructurerRouter.post(
  '/ai-extract',
  async (req: AuthenticatedRequest, res: Response) => {
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error:
          'خدمة التفصيل الذكي غير مهيأة حالياً لأن مفتاح GEMINI_API_KEY غير مضبوط على الخادم.',
        code: 'GEMINI_NOT_CONFIGURED',
      });
    }

    const chapterId = cleanText(req.body?.chapterId, 60);
    const chapterMeta =
      IRAQI_MATH_CHAPTERS.find((c) => c.id === chapterId) || IRAQI_MATH_CHAPTERS[0];

    const rawText = cleanText(req.body?.rawText, 30000);
    const fileName = cleanText(req.body?.fileName, 180);
    const mimeType = cleanText(req.body?.mimeType, 100).toLowerCase();
    const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
    const cleanedBase64 = rawBase64.includes(',')
      ? rawBase64.slice(rawBase64.indexOf(',') + 1).replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');

    if (!rawText && !cleanedBase64) {
      return res.status(400).json({
        error: 'يرجى لصق نص الدرس أو رفع صورة / ملف PDF لصفحة من الملزمة قبل بدء التفصيل الذكي.',
      });
    }

    if (cleanedBase64 && !ALLOWED_UPLOAD_MIMES.has(mimeType)) {
      return res.status(400).json({
        error: 'صيغة الملف غير مدعومة للتحليل الذكي. الصيغ المدعومة: PDF، PNG، JPG، WEBP.',
      });
    }

    try {
      const ai = getGeminiClient();
      const inputParts: Array<Record<string, any>> = [];

      if (cleanedBase64) {
        if (mimeType === 'application/pdf') {
          inputParts.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: cleanedBase64,
          });
        } else {
          inputParts.push({
            type: 'image',
            mime_type: mimeType,
            data: cleanedBase64,
          });
        }
      }

      const promptLines = [
        `حلّل المادة الدراسية التالية الخاصة بـ «${chapterMeta.title}» من منهج الرياضيات للصف السادس العلمي العراقي.`,
        fileName ? `اسم الملف المرفق: ${fileName}` : '',
        rawText ? `النص المُلصق من الدرس أو الملزمة:\n"""\n${rawText}\n"""` : '',
        'استخرج منها محتوى منظماً بدقة عالية يشمل:',
        '1) المواضيع أو الدروس الفرعية بعناوين واضحة وملخص مركز.',
        '2) المسائل المحلولة خطوة بخطوة (مع شرح سبب كل خطوة وأبرز خطأ شائع وسنة السؤال الوزاري إن ذُكرت).',
        '3) بطاقات قوانين سريعة للحفظ والمراجعة مع مثال تطبيقي موجز.',
        'استخدم صيغة LaTeX صحيحة محاطة بـ $...$ أو $$...$$ لجميع المعادلات والرموز الرياضية، وحافظ على لغة عربية علمية واضحة مطابقة للمنهج العراقي.',
      ].filter(Boolean);

      inputParts.push({
        type: 'text',
        text: promptLines.join('\n\n'),
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'أنت خبير تربوي متخصص في هيكلة مناهج الرياضيات للصف السادس العلمي العراقي بأسلوب بطاقات تعليمية واضحة ومنظمة (Course Hero / Photomath / Quizlet). التزم تماماً بالصيغة المطلوبة (JSON) ولا تختلق مسائل غير مستندة إلى المادة المعطاة، واستخدم LaTeX نظيفاً داخل $...$ أو $$...$$.',
        input: inputParts as any,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AI_EXTRACTION_SCHEMA as any,
        } as any,
      });

      const textOut = extractInteractionText(interaction);
      if (!textOut) {
        return res.status(502).json({
          error: 'لم يُرجع نموذج التحليل الذكي أي محتوى منظم. يرجى المحاولة بصورة أو نص أوضح.',
        });
      }

      const topics = parseAiDraftTopics(textOut);
      if (topics.length === 0) {
        return res.status(422).json({
          error:
            'تعذر استخراج مواضيع واضحة من المحتوى المرسل. تأكد من أن النص أو الصورة واضحة وتخص مادة الرياضيات.',
        });
      }

      return res.json({
        chapterId: chapterMeta.id,
        chapterTitle: chapterMeta.title,
        topics,
      });
    } catch (err: any) {
      const msg = String(err?.message || '');
      console.error('[CurriculumStructurer POST /ai-extract] error:', msg.slice(0, 300));
      if (err instanceof SyntaxError) {
        return res.status(502).json({
          error: 'أرجع نموذج التحليل الذكي صيغة غير مكتملة. يرجى تقليل حجم النص والمحاولة مرة أخرى.',
        });
      }
      return res.status(502).json({
        error: 'تعذر إتمام التفصيل الذكي عبر الخادم حالياً. يرجى المحاولة بعد قليل.',
      });
    }
  }
);
