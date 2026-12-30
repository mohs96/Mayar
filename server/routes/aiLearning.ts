import { adminDb } from "../lib/firebaseAdmin";
import { GoogleGenAI, Type, Schema, ThinkingLevel } from '@google/genai';
import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import { authenticateFirebaseUser, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import {
  FALLBACK_GEMINI_MODEL,
  PRIMARY_GEMINI_MODEL,
} from '../services/aiEngine/geminiClient';
import { generateContentWithFallback } from '../lib/aiModels';
import {
  getSharedGeminiClient,
} from '../lib/geminiClient';
import {
  AiClientError,
  resolveAiProvider,
  resolveAiProviderOrNull,
} from '../services/aiClient';
import { DocumentExtractionError } from '../lib/documentTextExtractor';
import {
  AiLanguage,
  IRAQI_MASTER_TEACHER_PEDAGOGY,
  appendLanguageInstruction,
  resolveRequestLanguage,
} from '../services/aiEngine/prompts';

export const aiLearningRouter = express.Router();
aiLearningRouter.use(authenticateFirebaseUser);

const staffRoles = ['teacher', 'editor', 'supervisor', 'admin', 'super_admin'];
const LEARNING_AI_TIMEOUT_MS = 35000;

const MATH_LATEX_FORMATTING_RULES = `قواعد تنسيق الرياضيات المعقدة والمتغيرات المتعددة (إلزامية):
- اكتب جميع المعادلات والرموز والمتغيرات ($x, y, z, i, \\omega, \\theta, \\alpha, \\beta$) والكسور ($\\frac{a}{b}$) والتكاملات ($\\int_a^b$) والمشتقات ($\\frac{dy}{dx}, f'(x)$) والغايات ($\\lim_{x \\to a}$) والجذور ($\\sqrt[n]{...}$) والمصفوفات والأنظمة ($$\\begin{cases} ... \\end{cases}$$) بصيغة LaTeX صحيحة ومحاطة حصراً بـ $...$ للصيغ المضمنة أو $$...$$ للمعادلات المستقلة.
- يمنع استخدام المحددات \\(...\\) أو \\[...\\]؛ استخدم $...$ و $$...$$ فقط ليتوافق مع KaTeX.
- حافظ على سلامة المعادلات متعددة المتغيرات والإشارات والأسس دون اختصار أو تحريف، وضع أي كلمة عربية داخل المعادلة ضمن \\text{...}.`;

async function withTimeout<T>(promise: Promise<T>, ms: number = LEARNING_AI_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI Request Timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const getAiClient = (): GoogleGenAI => {
  const provider = resolveAiProviderOrNull();
  if (provider === 'groq') {
    return undefined as unknown as GoogleGenAI;
  }
  if (provider === 'gemini') {
    return getSharedGeminiClient();
  }
  // Throws structured AiClientError('AI_KEY_MISSING', 503)
  resolveAiProvider();
  return undefined as unknown as GoogleGenAI;
};

async function generateLearningAiWithFallback(
  ai: GoogleGenAI | undefined,
  request: { contents: any; config?: any },
  options?: {
    models?: string[];
    perModelTimeoutMs?: Record<string, number> | number;
    thinkingLevel?: ThinkingLevel;
    fallbackThinkingLevel?: ThinkingLevel;
    language?: AiLanguage;
  }
) {
  const numericTimeout =
    typeof options?.perModelTimeoutMs === 'number'
      ? options.perModelTimeoutMs
      : LEARNING_AI_TIMEOUT_MS;
  const perModelMap =
    options?.perModelTimeoutMs && typeof options.perModelTimeoutMs === 'object'
      ? options.perModelTimeoutMs
      : undefined;

  const { response } = await generateContentWithFallback(
    ai,
    (model) => {
      const effectiveConfig: Record<string, any> = {
        ...(request.config || {}),
      };
      if (options?.language) {
        effectiveConfig.systemInstruction = appendLanguageInstruction(
          effectiveConfig.systemInstruction,
          options.language
        );
      }
      const activeThinking =
        model === FALLBACK_GEMINI_MODEL
          ? options?.fallbackThinkingLevel ?? ThinkingLevel.MINIMAL
          : options?.thinkingLevel ?? ThinkingLevel.LOW;
      if (activeThinking) {
        effectiveConfig.thinkingConfig = { thinkingLevel: activeThinking };
      }
      return {
        contents: request.contents,
        config: effectiveConfig,
      };
    },
    {
      preferredModels: options?.models,
      timeoutMs: numericTimeout,
      perModelTimeoutMs: perModelMap,
      contextLabel: 'AiLearning',
    }
  );
  return response;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(lower.replace('::ffff:', ''));
    }
    return false;
  }
  return true;
}

async function assertSafeImageUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط الصور الآمنة HTTPS');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('اسم المضيف غير مسموح به');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('عنوان IP غير مسموح به');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('تعذر التحقق من نطاق الرابط');
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('الرابط يشير إلى شبكة داخلية غير مسموح بها');
    }
  }
  return parsed;
}

// 1. Diagnose Mistake
const diagnoseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    mistakeCategory: {
      type: Type.STRING,
      description: "One of: Conceptual, Formula, Calculation, Sign, Algebra, Method selection, Misreading",
    },
    diagnosis: {
      type: Type.STRING,
      description: "Friendly Arabic explanation starting with 'يبدو أن المشكلة هنا في...' explaining why the student made this error",
    },
    correctionStep: {
      type: Type.STRING,
      description: "Clear step-by-step correction to fix this specific mistake",
    },
    remediationTip: {
      type: Type.STRING,
      description: "Concrete tip to avoid repeating this error in exams",
    }
  },
  required: ["mistakeCategory", "diagnosis", "correctionStep", "remediationTip"]
};

aiLearningRouter.post('/diagnose-mistake', async (req, res) => {
  try {
    const { questionText, options, userAnswer, correctAnswer, topic, studentId } = req.body;
    
    if (!questionText || userAnswer === undefined) {
      return res.status(400).json({ error: "بيانات السؤال أو الإجابة غير مكتملة" });
    }

    const ai = getAiClient();
    const prompt = `أنت خبير رياضيات للسادس الإعدادي العلمي في العراق.
قام طالب بحل السؤال التالي بشكل خاطئ، والمطلوب منك تحليل وتصنيف خطأ الطالب بدقة تربوية وعلمية:

نص السؤال:
${questionText}

${options ? `خيارات السؤال: ${JSON.stringify(options)}` : ''}
الموضوع: ${topic || 'رياضيات السادس العلمي'}

إجابة الطالب الخاطئة:
${JSON.stringify(userAnswer)}

الإجابة الصحيحة المعتمدة:
${JSON.stringify(correctAnswer)}

المطلوب:
1. صنف نوع الخطأ إلى واحد فقط من هذه التصنيفات بدقة:
- Conceptual (مفاهيمي: عدم فهم المفهوم الرياضي الأساسي)
- Formula (قانون: نسيان أو تطبيق خاطئ لصيغة القانون)
- Calculation (حسابي: خطأ في جدول الضرب أو الجمع أو القسمة)
- Sign (إشارة: خطأ في إشارة السالب أو نقل الأطراف)
- Algebra (جبري: خطأ في التحليل، فك الأقواس، أو توحيد المقامات)
- Method selection (اختيار طريقة: استخدام طريقة لا تناسب شكل المسألة)
- Misreading (قراءة السؤال: إغفال شرط بالسؤال مثل 'في الربع الثاني' أو 'الدور الأول')
2. اكتب تشخيصاً ودياً يبدأ بـ "يبدو أن المشكلة هنا في..."
3. اكتب خطوة التصحيح الدقيقة بصيغة LaTeX وخطوات واضحة
4. اكتب نصيحة ذهبية لمنع تكرار الخطأ في الامتحان الوزاري.`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: diagnoseSchema,
        }
      },
      { language: resolveRequestLanguage(req) }
    );

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Diagnose mistake error:", error);
    return res.status(500).json({
      mistakeCategory: "Conceptual",
      diagnosis: "يبدو أن هناك لبساً في تطبيق الخطوة الرياضية الخاصة بالسؤال.",
      correctionStep: "راجع خطوات الحل التفصيلي وقارنها مع إجابتك خطوة بخطوة.",
      remediationTip: "تدرب على سؤال إضافي مشابه لتثبيت الفكرة."
    });
  }
});

// 2. Progressive Hint / Socratic Step
const hintSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    hintText: {
      type: Type.STRING,
      description: "The hint or Socratic guidance text in Arabic with KaTeX math",
    },
    exploratoryQuestion: {
      type: Type.STRING,
      description: "A thoughtful guiding question for the student to prompt their thinking",
    },
    conceptReminder: {
      type: Type.STRING,
      description: "Brief reminder of the core rule or property involved without revealing the answer",
    }
  },
  required: ["hintText", "exploratoryQuestion"]
};

aiLearningRouter.post('/progressive-hint', async (req, res) => {
  try {
    const { questionText, topic, hintLevel = 1, isSocratic = false, previousDiscussion = [] } = req.body;

    const ai = getAiClient();
    const systemInstruction = `أنت معلّم مِعيار الذكي لمادة الرياضيات للسادس الإعدادي العلمي.
هدفك مساعدة الطالب على التفكير الذاتي وحل السؤال بنفسه دون حرق الجواب النهائي.
${isSocratic ? 'النمط السقراطي مفعّل: اسأل أسئلة موجهة خطوة بخطوة تقود الطالب لاكتشاف الحل بنفسه.' : ''}
مستوى التلميح المطلوب: ${hintLevel === 1 ? 'تلميح مبدئي خفيف يوضح البداية فقط' : hintLevel === 2 ? 'تلميح متوسط يوضح القانون والخطوة التالية' : 'تلميح قوي يقترب من الحل خطوة بخطوة مع إبقاء الناتج للطالب'}.
استخدم LaTeX الرياضي بدقة.`;

    const prompt = `السؤال الرياضي:
${questionText}
الموضوع: ${topic || 'عام'}
المحادثة السابقة إن وجدت:
${JSON.stringify(previousDiscussion)}

المطلوب:
توليد التلميح المناسب للمستوى ${hintLevel}، مع سؤال استكشافي يحث الطالب على الحل.`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: hintSchema,
        }
      },
      { language: resolveRequestLanguage(req) }
    );

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Progressive hint error:", error);
    return res.status(500).json({
      hintText: "تأكد من تحديد المعطيات والمطلوب بدقة، وفكر في القانون الأساسي الذي يربط بينهما.",
      exploratoryQuestion: "ما هو أول قانون يخطر في بالك عند قراءة هذا السؤال؟",
      conceptReminder: "التركيز على شروط المسألة هو مفتاح الحل."
    });
  }
});

// 3. AI Question Generator
const generatedQuestionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    questionText: { type: Type.STRING, description: "Problem statement in Arabic with LaTeX math" },
    questionType: { type: Type.STRING, description: "multiple_choice or numerical" },
    options: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "4 options for multiple choice with LaTeX",
    },
    correctAnswer: { type: Type.STRING, description: "The correct option or answer" },
    solution: { type: Type.STRING, description: "Detailed step-by-step mathematical proof/solution" },
    explanation: { type: Type.STRING, description: "Key takeaway explaining the underlying concept" },
    hints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-3 gradual hints",
    },
    mistakeTrap: { type: Type.STRING, description: "Common trap or misconception students fall into in this question" }
  },
  required: ["questionText", "questionType", "options", "correctAnswer", "solution", "explanation", "hints"]
};

aiLearningRouter.post('/generate-question', async (req, res) => {
  try {
    const { topic, difficulty = 'medium', focusArea } = req.body;

    const ai = getAiClient();
    const prompt = `أنت خبير واضعي أسئلة الرياضيات للمنهج العراقي (السادس العلمي).
المطلوب توليد سؤال تدريبي جديد عالي الجودة ومحكم رياضياً، ومطابق لنمط وأفكار المنهج:
الموضوع: ${topic || 'الأعداد المركبة'}
المستوى: ${difficulty} (easy / medium / hard)
${focusArea ? `التركيز على: ${focusArea}` : ''}

شروط إلزامية:
1. السؤال يجب أن يكون قابلاً للحل بدقة وله ناتج رياضي صريح وواضح.
2. ضع 4 خيارات متقاربة ومنطقية تعكس أخطاء الطلاب المعتادة.
3. اكتب خطوات الحل الرياضي كاملة وبالتفصيل مع KaTeX.
4. حدد الفخ أو الخطأ الشائع الذي قد يقع فيه الطالب.
5. لا تنسب السؤال لأي سنة وزارية، بل هو تدريبي خالص.

${MATH_LATEX_FORMATTING_RULES}`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: generatedQuestionSchema,
        }
      },
      { language: resolveRequestLanguage(req) }
    );

    const result = JSON.parse(response.text?.trim() || "{}");
    result.isAiGenerated = true;
    result.isMinisterial = false;
    result.verified = true;
    result.topic = topic;
    result.difficulty = difficulty;

    return res.json(result);
  } catch (error: any) {
    console.error("Generate question error:", error);
    return res.status(500).json({ error: "فشل توليد السؤال التدريبي. يرجى المحاولة مرة أخرى." });
  }
});

// 4. Admin AI Content Studio Generator
const contentStudioSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    beforeYouStart: {
      type: Type.OBJECT,
      properties: {
        whatYouWillLearn: { type: Type.ARRAY, items: { type: Type.STRING } },
        prerequisites: { type: Type.ARRAY, items: { type: Type.STRING } },
        whyItMatters: { type: Type.STRING }
      },
      required: ["whatYouWillLearn", "prerequisites", "whyItMatters"]
    },
    coreConcept: { type: Type.STRING, description: "The central concept explained clearly in plain Arabic" },
    detailedExplanation: { type: Type.STRING, description: "Deep pedagogical explanation with Markdown and math" },
    formulas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          latex: { type: Type.STRING },
          meaning: { type: Type.STRING },
          whenToUse: { type: Type.STRING },
          howToIdentify: { type: Type.STRING }
        },
        required: ["title", "latex", "meaning", "whenToUse", "howToIdentify"]
      }
    },
    workedExample: {
      type: Type.OBJECT,
      properties: {
        problem: { type: Type.STRING },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              stepNumber: { type: Type.NUMBER },
              action: { type: Type.STRING },
              math: { type: Type.STRING },
              why: { type: Type.STRING }
            },
            required: ["stepNumber", "action", "math", "why"]
          }
        },
        result: { type: Type.STRING }
      },
      required: ["problem", "steps", "result"]
    },
    commonMistakes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          mistake: { type: Type.STRING },
          correction: { type: Type.STRING },
          tip: { type: Type.STRING }
        },
        required: ["mistake", "correction", "tip"]
      }
    },
    tryYourself: {
      type: Type.OBJECT,
      properties: {
        questionText: { type: Type.STRING },
        options: { type: Type.ARRAY, items: { type: Type.STRING } },
        correctAnswer: { type: Type.STRING },
        hint: { type: Type.STRING },
        explanation: { type: Type.STRING }
      },
      required: ["questionText", "options", "correctAnswer", "hint", "explanation"]
    },
    miniQuiz: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctAnswer: { type: Type.STRING },
          explanation: { type: Type.STRING }
        },
        required: ["questionText", "options", "correctAnswer", "explanation"]
      }
    },
    executiveSummaryCards: {
      type: Type.ARRAY,
      description: "3 to 5 crisp visual summary cards ('الزبدة في 60 ثانية')",
      items: {
        type: Type.OBJECT,
        properties: {
          badge: { type: Type.STRING, description: "Short label e.g. الفكرة الأساسية or قاعدة ذهبية or فخ وزاري" },
          title: { type: Type.STRING },
          keyPoint: { type: Type.STRING },
          formulaLatex: { type: Type.STRING, description: "Optional pure LaTeX formula without surrounding $$" }
        },
        required: ["badge", "title", "keyPoint"]
      }
    },
    comparisonTable: {
      type: Type.OBJECT,
      description: "Optional compact comparison table when the lesson compares cases/rules/signs",
      properties: {
        title: { type: Type.STRING },
        headers: { type: Type.ARRAY, items: { type: Type.STRING } },
        rows: {
          type: Type.ARRAY,
          items: { type: Type.ARRAY, items: { type: Type.STRING } }
        }
      },
      required: ["headers", "rows"]
    },
    workedExamples: {
      type: Type.ARRAY,
      description: "3 progressive worked examples: starter (تمهيدي), textbook (منهجي), ministerial_level (تدريبي بمستوى وزاري — never claim invented years)",
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          level: { type: Type.STRING, description: "starter | textbook | ministerial_level" },
          title: { type: Type.STRING },
          problem: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.NUMBER },
                stageLabel: { type: Type.STRING, description: "Short Arabic label for this step" },
                mathLatex: { type: Type.STRING, description: "KaTeX math expression for this step" },
                whyIraqi: { type: Type.STRING, description: "Concise natural Iraqi-friendly explanation of why we took this step" },
                watchOut: { type: Type.STRING, description: "Optional brief warning about a frequent mistake in this step" }
              },
              required: ["stepNumber", "stageLabel", "mathLatex", "whyIraqi"]
            }
          },
          result: { type: Type.STRING }
        },
        required: ["level", "title", "problem", "steps", "result"]
      }
    },
    ministerialTraps: {
      type: Type.ARRAY,
      description: "2 to 4 frequent exam traps contrasting wrong vs right approaches",
      items: {
        type: Type.OBJECT,
        properties: {
          trapTitle: { type: Type.STRING },
          wrongApproachLatex: { type: Type.STRING },
          rightApproachLatex: { type: Type.STRING },
          goldenRule: { type: Type.STRING }
        },
        required: ["trapTitle", "wrongApproachLatex", "rightApproachLatex", "goldenRule"]
      }
    },
    examBlueprint: {
      type: Type.OBJECT,
      description: "Compact exam guide for how this lesson shows up in ministerial exams",
      properties: {
        typicalMarks: { type: Type.STRING, description: "e.g. عادةً 10 درجات (فرع واحد)" },
        keyIndicatorsInQuestion: { type: Type.ARRAY, items: { type: Type.STRING } },
        decisionTreeSteps: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: ["typicalMarks", "keyIndicatorsInQuestion", "decisionTreeSteps"]
    },
    explanationLevels: {
      type: Type.OBJECT,
      properties: {
        quick: { type: Type.STRING, description: "Level 1: Quick 2-minute overview" },
        simplified: { type: Type.STRING, description: "Level 2: Intuitive explanation with real-world analogies" },
        detailed: { type: Type.STRING, description: "Level 3: Full structured step-by-step curriculum explanation" },
        advanced: { type: Type.STRING, description: "Level 4: Advanced rigorous deep-dive with edge cases" }
      },
      required: ["quick", "simplified", "detailed", "advanced"]
    }
  },
  required: [
    "beforeYouStart",
    "coreConcept",
    "detailedExplanation",
    "formulas",
    "workedExample",
    "commonMistakes",
    "tryYourself",
    "miniQuiz",
    "explanationLevels",
    "executiveSummaryCards",
    "workedExamples",
    "ministerialTraps",
    "examBlueprint"
  ]
};

function normalizeProgressiveWorkedExamples(raw: any): any[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw
    .filter((ex: any) => ex && typeof ex.problem === 'string' && ex.problem.trim().length > 0)
    .map((ex: any, idx: number) => {
      const level = ['starter', 'textbook', 'ministerial_level'].includes(ex.level)
        ? ex.level
        : idx === 0
          ? 'starter'
          : idx === 1
            ? 'textbook'
            : 'ministerial_level';
      const steps = Array.isArray(ex.steps)
        ? ex.steps.map((st: any, sIdx: number) => ({
            stepNumber: Number(st.stepNumber) || sIdx + 1,
            stageLabel: String(st.stageLabel || st.action || `الخطوة ${sIdx + 1}`).trim(),
            mathLatex: String(st.mathLatex || st.math || '').trim(),
            whyIraqi: String(st.whyIraqi || st.why || '').trim(),
            ...(st.watchOut ? { watchOut: String(st.watchOut).trim() } : {}),
          }))
        : [];
      return {
        id: String(ex.id || `ex-${level}-${idx + 1}`).trim(),
        level,
        title: String(ex.title || (level === 'starter' ? 'مثال تمهيدي' : level === 'textbook' ? 'مثال منهجي' : 'مثال تدريبي بمستوى وزاري')).trim(),
        label: level === 'ministerial_level' ? 'تدريبي بمستوى وزاري' : undefined,
        problem: String(ex.problem).trim(),
        steps,
        result: String(ex.result || '').trim(),
      };
    });
}

function normalizeStructuredContentOutput(raw: any) {
  if (!raw || typeof raw !== 'object') return raw;
  const workedExamples = normalizeProgressiveWorkedExamples(raw.workedExamples);
  return {
    ...raw,
    ...(workedExamples ? { workedExamples } : {}),
  };
}

aiLearningRouter.post('/content-studio/generate', requireRoles(staffRoles), async (req, res) => {
  try {
    const { lessonTitle, chapterTitle, unitTitle, learningObjectives = [] } = req.body;

    if (!lessonTitle) {
      return res.status(400).json({ error: "عنوان الدرس مطلوب" });
    }

    const ai = getAiClient();
    const prompt = `أنت المساعد الذكي لمؤلفي المناهج في منصة مِعيار التعليمية لمادة الرياضيات للسادس الإعدادي العلمي (العراق).
قم بتوليد محتوى تعليمي بصري وتفاعلي كامل ومتكامل للدرس التالي، ليدخل في مسار المراجعة والاعتماد (Draft -> Review -> Approve -> Publish):

عنوان الدرس: ${lessonTitle}
الفصل: ${chapterTitle || 'المنهج العراقي'}
الوحدة: ${unitTitle || 'عام'}
الأهداف التعليمية: ${learningObjectives.join(', ')}

${IRAQI_MASTER_TEACHER_PEDAGOGY}

المطلوب هيكل تعليمي احترافي يضم المراحل الآتية:
A. قبل أن تبدأ: ماذا ستتعلم، المتطلبات السابقة، الأهمية
B. الفكرة ببساطة
C. الشرح التفصيلي المنظم بنقاط قصيرة مع صياغة رياضية محكمة بـ LaTeX
D. بطاقات الملخص السريع executiveSummaryCards (3 إلى 5 بطاقات: "الزبدة في 60 ثانية") + comparisonTable إن كان الدرس يقارن بين حالات/قوانين/إشارات
E. القوانين الأساسية formulas: المعنى، متى تستخدم ("شوكت نستخدمه؟")، كيف يتعرف الطالب عليها ("الدليل بالسؤال")
F. الأمثلة المتدرجة workedExamples (3 أمثلة: starter تمهيدي، textbook منهجي، ministerial_level تدريبي بمستوى وزاري — يُمنع اختلاق سنة أو دور وزاري). كل خطوة تشمل stageLabel و mathLatex و whyIraqi ("ليش سوينا هاي الخطوة؟") و watchOut اختياري.
G. مثال محلول أساسي workedExample (للتوافق الخلفي)
H. الفخاخ الوزارية ministerialTraps (خطأ شائع بـ LaTeX مقابل الحل الصحيح بـ LaTeX + القاعدة الذهبية) + commonMistakes
I. خارطة الامتحان examBlueprint (الدرجة المتوقعة عادةً، الكلمات الدالة بالسؤال، خطوات شجرة القرار لاختيار الطريقة)
J. جرب بنفسك: سؤال تطبيقي فوري مع خيارات وتلميح
K. اختبار سريع (Mini Quiz) من سؤالين مع الشرح
L. أربعة مستويات من الشرح: سريع / مبسط / تفصيلي / متقدم

${MATH_LATEX_FORMATTING_RULES}`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: contentStudioSchema,
        }
      },
      {
        thinkingLevel: ThinkingLevel.MEDIUM,
        fallbackThinkingLevel: ThinkingLevel.MINIMAL,
        language: resolveRequestLanguage(req),
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 42000,
          [FALLBACK_GEMINI_MODEL]: 14000,
        },
      }
    );

    const result = normalizeStructuredContentOutput(JSON.parse(response.text?.trim() || "{}"));
    return res.json(result);
  } catch (error: any) {
    console.error("Content studio generate error:", error);
    return res.status(500).json({ error: "تعذر توليد المحتوى الذكي حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// Flashcard Image Analysis Schema
const flashcardAnalysisSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    simplifiedTitle: {
      type: Type.STRING,
      description: "Concise title starting with an emoji like ⚠️ لا تنسَ C or ⛔ انتبه إلى إشارة السالب"
    },
    shortExplanation: {
      type: Type.STRING,
      description: "Brief, clear explanation of the mathematical concept or note depicted in the image"
    },
    whyIsItWrong: {
      type: Type.STRING,
      description: "Precise mathematical justification of why this error happens or why this mistake is dangerous"
    },
    howToAvoid: {
      type: Type.STRING,
      description: "Concrete step-by-step guideline on how the student should avoid this error"
    },
    whatToRemember: {
      type: Type.STRING,
      description: "A short golden exam rule to remember in 5 seconds (قاعدة ذهبية للامتحان)"
    },
    formulaOrLatex: {
      type: Type.STRING,
      description: "Relevant LaTeX math formula, e.g. \\int f(x) dx = F(x) + C or similar"
    }
  },
  required: ["simplifiedTitle", "shortExplanation", "whyIsItWrong", "howToAvoid", "whatToRemember"]
};

// 7. Flashcard Vision Analysis from Real Uploaded Image
aiLearningRouter.post('/flashcard/analyze-image', async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg', topic, chapterTitle, category } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: "بيانات الصورة مطلوبة للتحليل" });
    }

    // Clean base64 string if it contains data URI prefix
    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;

    const ai = getAiClient();
    const prompt = `أنت خبير تدريس وتصحيح امتحانات الرياضيات الوزارية للسادس الإعدادي العلمي في العراق.
أمامك صورة أصلية وحقيقية مرفوعة لبطاقة سريعة من ميزة "قبل الامتحان بـ5 دقائق".
الصورة قد تكون:
- خطأ شائع في الحلول الوزارية (مثل نسيان C في التكامل، أو قسمة على صفر، أو إهمال الجذر السالب).
- ملاحظة ذهبية حاسمة أو قانون ملخص.
- تحذير من فخ وزاري متكرر.

المطلوب بدقة:
1. اقرأ وحلل ما تحتويه الصورة بالتحديد وبدون تأليف أو اختراع لمنهج غير موجود.
2. استخرج الشرح المنظم وفق النموذج:
   - عنوان مبسط جذاب وواضح يبدأ برمز تعبيري (مثل: ⚠️ لا تنسَ C).
   - شرح مختصر ومفهوم.
   - لماذا هذا خطأ؟ (السبب الرياضي الأكاديمي).
   - كيف أتجنبه؟ (الخطوة الصحيحة والبديلة).
   - ماذا أتذكر في الامتحان؟ (قاعدة سريعة تلخص الأمر في ثوانٍ معدودة).
   - صيغة رياضية بـ LaTeX إن وجدت.
${topic ? `الموضوع المحدد: ${topic}` : ''}
${chapterTitle ? `الفصل: ${chapterTitle}` : ''}
${category ? `التصنيف: ${category}` : ''}`;

    const response = await generateLearningAiWithFallback(ai, {
      contents: [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          }
        },
        { text: prompt }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: flashcardAnalysisSchema,
      }
    });

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Flashcard image analysis error:", error);
    return res.status(500).json({ error: "تعذر تحليل صورة البطاقة حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// 8. In-Card Interactive AI Tutor for Flashcards
aiLearningRouter.post('/flashcard/interact', async (req, res) => {
  try {
    const { 
      cardTitle, 
      topic, 
      whyIsItWrong, 
      howToAvoid, 
      whatToRemember, 
      action, 
      studentQuestion 
    } = req.body;

    const ai = getAiClient();

    let actionPrompt = "";
    if (action === 'explain_more') {
      actionPrompt = "الطالب ضغط على زر: 'اشرح لي أكثر'. اشرح له الفكرة بالتفصيل وبأسلوب مشجع وتشبيه دقيق يرسخ الفكرة دون تعقيد.";
    } else if (action === 'give_example') {
      actionPrompt = "الطالب ضغط على زر: 'أعطني مثالاً'. قدّم مثالاً رياضياً حقيقياً واضحاً من منهج السادس العلمي مع الحل النموذجي بالخطوات مبيناً الموضع الذي يقع فيه الخطأ عادة وكيف نتفاداه.";
    } else if (action === 'test_me') {
      actionPrompt = "الطالب ضغط على زر: 'اختبرني'. أعطه سؤالاً سريعاً وذكياً من سطرين مع خيارات (أ، ب، ج، د) وتلميح لاختبار فهمه لهذه البطاقة بالتحديد.";
    } else if (action === 'similar_trap') {
      actionPrompt = "الطالب ضغط على زر: 'هل يوجد خطأ مشابه؟'. اذكر له فخاً أو خطأً مشابهاً يحدث لنفس الموضوع أو الدالة في الامتحانات الوزارية وكيف يميز بينهما.";
    } else {
      actionPrompt = `سؤال الطالب الخاص حول هذه البطاقة: "${studentQuestion || 'اشرح لي'}". أجب الطالب بوضوح وتأكيد على القواعد الصحيحة.`;
    }

    const prompt = `أنت معلم مِعيار الذكي لمادة الرياضيات للسادس الإعدادي العلمي (العراق).
أنت الآن داخل بطاقة سريعة بعنوان: "${cardTitle || 'تنبيه وزاري'}"
الموضوع: ${topic || 'رياضيات'}
لماذا هو خطأ: ${whyIsItWrong || ''}
كيف نتجنبه: ${howToAvoid || ''}
ماذا نتذكر: ${whatToRemember || ''}

المطلوب:
${actionPrompt}

اكتب الإجابة باللغة العربية الواضحة المباشرة مستخدماً KaTeX للصيغ الرياضية إن لزم (بين $ و $$).`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: prompt,
      },
      { language: resolveRequestLanguage(req) }
    );

    const reply = response.text || "عفواً، لم أتمكن من صياغة الرد، حاول مرة أخرى.";
    return res.json({ reply });
  } catch (error: any) {
    console.error("Flashcard interact error:", error);
    return res.status(500).json({ error: "تعذر التفاعل مع البطاقة حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// =========================================================================
// 9. AI-Assisted Ministerial Question Classification & Duplicate Detection
// =========================================================================

const ministerialClassificationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    chapterTitle: {
      type: Type.STRING,
      description: "Proposed curriculum chapter (e.g. الأعداد المركبة, التفاضل, التكامل, الهندسة المجسمة)"
    },
    chapterConfidence: {
      type: Type.NUMBER,
      description: "Confidence in chapter classification between 0 and 1 (e.g. 0.96)"
    },
    topic: {
      type: Type.STRING,
      description: "Specific curriculum topic/sub-concept (e.g. التكامل بالتجزئة, مبرهنة ديموافر, التقريب باستخدام التفاضلات)"
    },
    topicConfidence: {
      type: Type.NUMBER,
      description: "Confidence in topic classification between 0 and 1 (e.g. 0.91)"
    },
    unitTitle: {
      type: Type.STRING,
      description: "Estimated unit or section title"
    },
    lessonTitle: {
      type: Type.STRING,
      description: "Estimated lesson name in Iraqi 6th scientific curriculum"
    },
    questionType: {
      type: Type.STRING,
      description: "essay or multiple_choice"
    },
    difficulty: {
      type: Type.STRING,
      description: "easy, medium, hard, very_hard"
    },
    explanation: {
      type: Type.STRING,
      description: "Brief rationale explaining why this classification was proposed"
    },
    overallConfidence: {
      type: Type.NUMBER,
      description: "Overall confidence score between 0 and 1"
    },
    needsReview: {
      type: Type.BOOLEAN,
      description: "true if overallConfidence < 0.85 or question is ambiguous"
    },
    duplicateMatch: {
      type: Type.OBJECT,
      properties: {
        matchStatus: { type: Type.STRING, description: "new, similar, or duplicate" },
        similarityScore: { type: Type.NUMBER, description: "0 to 1 score of resemblance to existing bank questions" },
        similarQuestionId: { type: Type.STRING, description: "ID of most similar existing question if detected" },
        similarQuestionText: { type: Type.STRING, description: "Excerpt of matching question" },
        notes: { type: Type.STRING, description: "Difference notes (e.g. same concept with modified numeric coefficients)" }
      },
      required: ["matchStatus", "similarityScore"]
    }
  },
  required: [
    "chapterTitle", 
    "chapterConfidence", 
    "topic", 
    "topicConfidence", 
    "questionType", 
    "difficulty", 
    "overallConfidence", 
    "needsReview",
    "duplicateMatch"
  ]
};

// Batch or Single Ministerial Classification
aiLearningRouter.post('/classify-ministerial', requireRoles(staffRoles), async (req, res) => {
  try {
    const { 
      questionText, 
      existingQuestions = [], 
      availableChapters = [], 
      availableLessons = [] 
    } = req.body;

    if (!questionText || typeof questionText !== 'string' || !questionText.trim()) {
      return res.status(400).json({ error: "نص السؤال الوزاري مطلوب للتحليل" });
    }

    const ai = getAiClient();

    // Summarize existing sample questions for duplicate checking
    const existingSnippet = Array.isArray(existingQuestions) && existingQuestions.length > 0
      ? existingQuestions.slice(0, 30).map((q: any, idx: number) => 
          `[ID: ${q.id || idx}] ${q.questionText?.slice(0, 180)}`
        ).join('\n')
      : "لا توجد أسئلة سابقة متوفرة للمقارنة.";

    const chaptersSnippet = Array.isArray(availableChapters) && availableChapters.length > 0
      ? availableChapters.map((c: any) => c.title || c.name).join(', ')
      : "الأعداد المركبة, القطوع المخروطية, التفاضل, التكامل, المعادلات التفاضلية, الهندسة المجسمة";

    const prompt = `أنت خبير محترف ومحكّم وزاري لمادة الرياضيات للسادس العلمي في العراق.
مهمتك: تصنيف سؤال وزاري واقتراح البيانات الوصفية بدقة رياضية صارمة، وفحص ما إذا كان مكرراً أو مشابهاً لأسئلة سابقة.

قواعد صارمة:
1. لا تنشر أو تقر تصنيفاً نهائياً دون فحص دقيق.
2. إذا كانت الثقة أقل من 85% أو كان السؤال يحتمل عدة مواضيع، ضع needsReview: true.
3. دقق في الفصول المتاحة: ${chaptersSnippet}.
4. قارن نص السؤال مع بنك الأسئلة الموجود أدناه لكشف التكرار أو التشابه في الفكرة:
${existingSnippet}

نص السؤال الوزاري المراد تصنيفه:
"""
${questionText.trim()}
"""

المطلوب بدقة:
- اقتراح الفصل مع نسبة ثقة (0 إلى 1).
- اقتراح الموضوع مع نسبة ثقة (0 إلى 1).
- اقتراح الدرس والوحدة.
- اقتراح نوع السؤال (essay أو multiple_choice).
- تحديد مستوى الصعوبة (easy, medium, hard, very_hard).
- كشف التكرار: هل السؤال مطابق (duplicate) أم مشابه بفكرة وأرقام مختلفة (similar) أم جديد كلياً (new).
- نسبة الثقة الكلية overallConfidence (إذا كانت < 0.85 فاجعل needsReview: true).`;

    const response = await generateLearningAiWithFallback(ai, {
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: ministerialClassificationSchema,
      }
    });

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Classify ministerial error:", error);
    return res.status(500).json({ error: "فشل تصنيف السؤال الوزاري حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// =========================================================================
// 10. AI Flashcard Metadata Extraction & Classification from Image
// =========================================================================

const flashcardClassificationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    chapterTitle: { type: Type.STRING, description: "Suggested chapter name" },
    chapterConfidence: { type: Type.NUMBER, description: "Chapter confidence 0 to 1" },
    topic: { type: Type.STRING, description: "Specific topic in curriculum" },
    topicConfidence: { type: Type.NUMBER, description: "Topic confidence 0 to 1" },
    unitTitle: { type: Type.STRING },
    lessonTitle: { type: Type.STRING },
    mistakeCategory: { 
      type: Type.STRING, 
      description: "common_mistake, critical_note, exam_warning, formula_trick" 
    },
    priority: { 
      type: Type.STRING, 
      description: "high, medium, low" 
    },
    title: { type: Type.STRING, description: "Title with emoji e.g. ⚠️ فخ إشارة السالب" },
    whyIsItWrong: { type: Type.STRING, description: "Exact reason why this is considered an error" },
    howToAvoid: { type: Type.STRING, description: "How to avoid this error step by step" },
    whatToRemember: { type: Type.STRING, description: "Golden exam rule to remember in 5s" },
    shortExample: { type: Type.STRING, description: "Short mathematical illustrative example" },
    goldenRule: { type: Type.STRING, description: "One-line memorable rule" },
    confidence: { type: Type.NUMBER, description: "Overall confidence score 0 to 1" },
    isReliable: { 
      type: Type.BOOLEAN, 
      description: "false if image is blurry, handwritten illegibly, cut-off, or non-mathematical" 
    },
    unreliableReason: { 
      type: Type.STRING, 
      description: "Explanation if image is low-confidence or needs manual review" 
    }
  },
  required: [
    "chapterTitle", 
    "chapterConfidence", 
    "topic", 
    "mistakeCategory", 
    "priority", 
    "title", 
    "whyIsItWrong", 
    "howToAvoid", 
    "whatToRemember", 
    "confidence", 
    "isReliable"
  ]
};

aiLearningRouter.post('/flashcard/classify-image', requireRoles(staffRoles), async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg', availableChapters = [] } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: "بيانات الصورة مطلوبة للتحليل والتصنيف" });
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const ai = getAiClient();

    const chaptersSnippet = Array.isArray(availableChapters) && availableChapters.length > 0
      ? availableChapters.map((c: any) => c.title || c.name).join(', ')
      : "الأعداد المركبة, القطوع المخروطية, التفاضل, التكامل, المعادلات التفاضلية, الهندسة المجسمة";

    const prompt = `أنت خبير إعداد بطاقات الأخطاء والملاحظات المركزة ("قبل الامتحان بـ 5 دقائق") لمنهج الرياضيات للسادس العلمي في العراق.
أمامك صورة أصلية لبطاقة أو خطأ شائع أو ملاحظة هامة.

المطلوب:
1. فحص وضوح الصورة وموثوقيتها:
   - إذا كانت الصورة مشوشة، مقطوعة، غير واضحة، أو غير متعلقة بالرياضيات، ضع isReliable: false واكتب unreliableReason: "الصورة غير واضحة أو مقطوعة وتحتاج مراجعة يدوية" وضع ثقة منخفضة (< 0.7).
2. إذا كانت واضحة، استخرج بدقة:
   - الفصل المقترح (ضمن: ${chaptersSnippet}) مع نسبة الثقة (0 إلى 1).
   - الموضوع الدقيق مع نسبة الثقة.
   - تصنيف الخطأ: common_mistake, critical_note, exam_warning, أو formula_trick.
   - الأولوية: high (هام جداً وشائع), medium, low.
   - العنوان الجذاب، سبب الخطأ الأكاديمي، كيف يتجنبه، القاعدة الذهبية للامتحان، ومثال رياضي قصير بـ LaTeX إن وجد.
3. تذكر: ممنوع أي تأليف لمعلومات خارج ما توضحه الصورة.`;

    const response = await generateLearningAiWithFallback(ai, {
      contents: [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          }
        },
        { text: prompt }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: flashcardClassificationSchema,
      }
    });

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Flashcard image classification error:", error);
    return res.status(500).json({ error: "تعذر تصنيف صورة البطاقة حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// =========================================================================
// 11. AI Textbook Page Linking & Topic Extraction
// =========================================================================

const textbookLinkingSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    suggestedChapterTitle: { type: Type.STRING, description: "Suggested chapter name" },
    suggestedLessonTitle: { type: Type.STRING, description: "Suggested lesson name" },
    heading: { type: Type.STRING, description: "Main section heading on page" },
    summary: { type: Type.STRING, description: "Concise summary of mathematical concepts on page" },
    extractedKeyTopics: { 
      type: Type.ARRAY, 
      items: { type: Type.STRING },
      description: "List of key math concepts found on this page"
    },
    confidence: { type: Type.NUMBER, description: "Confidence in curriculum mapping from 0 to 1" },
    explanation: { type: Type.STRING, description: "Why this lesson linking is suggested" }
  },
  required: ["suggestedChapterTitle", "suggestedLessonTitle", "heading", "summary", "extractedKeyTopics", "confidence"]
};

aiLearningRouter.post('/textbook/link-page', requireRoles(staffRoles), async (req, res) => {
  try {
    const { 
      pageNumber, 
      extractedText, 
      textbookTitle, 
      availableChapters = [], 
      availableLessons = [] 
    } = req.body;

    if (!extractedText && !pageNumber) {
      return res.status(400).json({ error: "بيانات الصفحة أو النص المستخرج مطلوبة للتحليل" });
    }

    const ai = getAiClient();

    const chaptersContext = availableChapters.map((c: any) => c.title || c.name).join(', ');
    const lessonsContext = availableLessons.slice(0, 30).map((l: any) => `${l.title} (الفصل: ${l.chapterId || ''})`).join('; ');

    const prompt = `أنت خبير مناهج الرياضيات المعتمدة للسادس الإعدادي العلمي في العراق.
المطلوب تحليل محتوى الصفحة رقم ${pageNumber || 'غير محددة'} من الكتاب المنهجي: "${textbookTitle || 'كتاب الرياضيات'}":

النص المستخرج أو ملخص الصفحة:
"""
${(extractedText || '').slice(0, 2500)}
"""

قائمة الفصول في المنهج: ${chaptersContext}
نماذج من الدروس: ${lessonsContext}

المطلوب:
1. اقتراح الفصل والدرس الذي تنتمي إليه هذه الصفحة مع نسبة ثقة (0 إلى 1).
2. استخراج العنوان الرئيسي والملخص العلمي الدقيق بدون أي تحريف للمصدر الأصلي.
3. استخراج قائمة بالمفاهيم الأساسية (Key Topics).
4. عدم التعديل على النص الأصلي إطلاقاً، بل اقتراح الربط الفهرسي فقط.`;

    const response = await generateLearningAiWithFallback(ai, {
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: textbookLinkingSchema,
      }
    });

    const result = JSON.parse(response.text?.trim() || "{}");
    return res.json(result);
  } catch (error: any) {
    console.error("Textbook link page error:", error);
    return res.status(500).json({ error: "تعذر تحليل وربط صفحة الكتاب حالياً. يرجى المحاولة مرة أخرى." });
  }
});

// 8. AI Vision: Evaluate Student Solution Paper
const solutionPaperSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isLegible: { type: Type.BOOLEAN, description: "True if handwriting is readable, false if too blurry/dark/unreadable" },
    legibilityConfidence: { type: Type.NUMBER, description: "0.0 to 1.0 confidence in handwriting readability" },
    legibilityMessage: { type: Type.STRING, description: "Message explaining if image is clear or if re-upload is needed" },
    detectedSteps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stepNumber: { type: Type.INTEGER },
          description: { type: Type.STRING },
          mathExpression: { type: Type.STRING },
          isCorrect: { type: Type.BOOLEAN },
          mistakeType: { type: Type.STRING },
          feedback: { type: Type.STRING }
        },
        required: ["stepNumber", "description", "isCorrect"]
      }
    },
    lawsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
    finalResultMatches: { type: Type.BOOLEAN },
    identifiedMistakeCategory: { 
      type: Type.STRING, 
      description: "One of: Sign Error, Formula Selection, Integration Constant, Algebraic Simplification, Derivative Rule, Conceptual Understanding, None" 
    },
    suggestedScore: { type: Type.NUMBER, description: "Advisory score out of maxMarks" },
    suggestedFeedback: { type: Type.STRING, description: "Respectful pedagogical feedback for the teacher to review" }
  },
  required: ["isLegible", "legibilityConfidence", "lawsUsed", "suggestedScore", "suggestedFeedback"]
};

aiLearningRouter.post('/analyze-solution-image', requireRoles(staffRoles), async (req, res) => {
  try {
    const { questionText, topic, pages = [], maxMarks = 20, officialSolution } = req.body;

    if (!questionText) {
      return res.status(400).json({ error: "نص السؤال مطلوب للتحليل" });
    }

    if (!pages || pages.length === 0) {
      return res.status(400).json({ error: "لا توجد صفحات حل مرفوعة" });
    }

    const ai = getAiClient();
    const contents: any[] = [];

    // System and context prompt
    const instructions = `أنت مساعد خبير ومصحح رياضيات لمنهج السادس الإعدادي العلمي (العراق) في منصة "مِعيار".
المهمة:
فحص أوراق حل الطالب المرفوعة ومساعدة الأستاذ في التقييم الأولي كـ (AI Suggested Feedback).
تنبيه حاسم:
1. أنت لست صاحب القرار النهائي في الدرجة؛ رأيك استشاري لمساعدة المدرس.
2. إذا كانت الصورة مشوشة أو غير مقروءة أو مقطوعة: اضبط isLegible: false واكتب صراحة: "لم نتمكن من قراءة الحل بشكل موثوق. يرجى رفع صورة أوضح."، ولا تخمن أبداً (Strict Zero Hallucination).
3. تتبع الخطوات الرياضية، القوانين المستخدمة، العمليات الحسابية، حدد موضع الخطأ الدقيق ونوعه بدقة (Sign Error, Formula Selection, Integration Constant, Algebraic Simplification, Derivative Rule, Conceptual Understanding).
4. اقترح درجة استرشادية من ${maxMarks} بناءً على صحة الخطوات (Partial Credit).

بيانات السؤال:
${questionText}
الموضوع: ${topic || 'رياضيات السادس العلمي'}
الدرجة الكاملة: ${maxMarks}
${officialSolution ? `الحل النموذجي المعتمد:\n${officialSolution}` : ''}`;

    contents.push({ text: instructions });

    // Process image pages
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const url = typeof p === 'string' ? p : (p?.originalUrl || p?.url);
      if (url && url.startsWith('data:image/')) {
        const matches = url.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
        if (matches) {
          contents.push({
            inlineData: {
              mimeType: matches[1],
              data: matches[2]
            }
          });
        }
      } else if (url && typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
        let safeUrl: URL;
        try {
          safeUrl = await assertSafeImageUrl(url);
        } catch (ssrfErr: any) {
          return res.status(400).json({ error: ssrfErr?.message || 'رابط الصورة غير آمن أو غير مسموح به' });
        }
        try {
          const imgRes = await fetch(safeUrl.toString(), {
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
          });
          if (!imgRes.ok) {
            return res.status(400).json({ error: 'تعذر تحميل صورة الحل من الرابط المحدد' });
          }
          const mimeTypeHeader = (imgRes.headers.get('content-type') || '').toLowerCase();
          if (!mimeTypeHeader.startsWith('image/')) {
            return res.status(400).json({ error: 'يجب أن يشير الرابط إلى ملف صورة صالح فقط' });
          }
          const contentLength = Number(imgRes.headers.get('content-length') || 0);
          if (contentLength > 8 * 1024 * 1024) {
            return res.status(400).json({ error: 'حجم الصورة يتجاوز الحد الأقصى المسموح (8 ميجابايت)' });
          }
          const arrayBuffer = await imgRes.arrayBuffer();
          if (arrayBuffer.byteLength > 8 * 1024 * 1024) {
            return res.status(400).json({ error: 'حجم الصورة يتجاوز الحد الأقصى المسموح (8 ميجابايت)' });
          }
          const buffer = Buffer.from(arrayBuffer);
          const mimeType = mimeTypeHeader.split(';')[0] || 'image/jpeg';
          contents.push({
            inlineData: {
              mimeType,
              data: buffer.toString('base64')
            }
          });
        } catch (fetchErr) {
          console.warn(`Failed to fetch image page ${i + 1}:`, fetchErr);
        }
      }
    }

    const response = await generateLearningAiWithFallback(ai, {
      contents,
      config: {
        responseMimeType: "application/json",
        responseSchema: solutionPaperSchema,
      }
    });

    const result = JSON.parse(response.text?.trim() || "{}");
    result.analyzedAt = new Date().toISOString();
    result.maxScore = maxMarks;

    return res.json(result);
  } catch (error: any) {
    console.error("Analyze solution image error:", error);
    return res.status(500).json({
      isLegible: false,
      legibilityConfidence: 0,
      legibilityMessage: "لم نتمكن من قراءة الحل بشكل موثوق بسبب خطأ في المعالجة. يرجى مراجعة الأستاذ أو رفع صورة أوضح.",
      lawsUsed: [],
      suggestedScore: 0,
      suggestedFeedback: "تعذر إتمام التحليل البصري الآلي للحل. تم تحويل الورقة إلى المدرس للمراجعة اليدوية المباشرة.",
      error: "تعذر تحليل ورقة الحل حالياً.",
      analyzedAt: new Date().toISOString()
    });
  }
});

// =========================================================================
// 12. Scanned / Image-Only Textbook Page OCR (Staff Only)
// =========================================================================

const textbookOcrSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isLegible: {
      type: Type.BOOLEAN,
      description: 'true if printed text or mathematical notation in the image is readable, false if blank/blurred/illegible'
    },
    legibilityConfidence: {
      type: Type.NUMBER,
      description: 'Confidence score from 0.0 to 1.0 in OCR text legibility'
    },
    extractedText: {
      type: Type.STRING,
      description: 'Verbatim extracted Arabic/English text and KaTeX-formatted math formulas from the scanned page. Empty string if illegible.'
    },
    heading: {
      type: Type.STRING,
      description: 'Main heading or section title on the page if visible'
    },
    summary: {
      type: Type.STRING,
      description: 'Brief faithful 1-2 line summary of the page topic without inventing missing text'
    },
    detectedPrintedPageNumber: {
      type: Type.NUMBER,
      description: 'The printed book page number visible in the header/footer margin of the scanned page, if clearly readable (null/0 if not visible)'
    },
    extractedFormulas: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Distinct mathematical equations or formulas visible on this page formatted in LaTeX'
    },
    warningMessage: {
      type: Type.STRING,
      description: 'Warning if page is partially blurry, blank, or requires manual verification'
    }
  },
  required: ['isLegible', 'legibilityConfidence', 'extractedText']
};

aiLearningRouter.post('/textbook/ocr-page', requireRoles(staffRoles), async (req, res) => {
  try {
    const { pageNumber = 1, imageBase64, mimeType = 'image/jpeg', textbookTitle } = req.body;

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'صورة الصفحة مطلوبة لإجراء التعرف البصري (OCR).' });
    }

    const dataUrlMatch = imageBase64.match(/^data:([^;]+);base64,/i);
    const resolvedMimeType = dataUrlMatch?.[1] || String(mimeType || 'image/jpeg');
    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    if (cleanBase64.length > 14 * 1024 * 1024) {
      return res.status(400).json({ error: 'حجم صورة الصفحة يتجاوز الحد المسموح.' });
    }

    const ai = getAiClient();
    const prompt = `الصفحة المرسلة (ترقيم استرشادي ${Number(pageNumber) || 1})${textbookTitle ? ` من كتاب "${textbookTitle}"` : ''}.
استخرج محتوى الصفحة بصيغة JSON المطلوبة وفق قواعد الدقة الصارمة:
1. استخرج النص المطبوع والمعادلات الظاهرة بأمانة وبصيغة LaTeX ($...$) داخل extractedText دون تكرار أو حشو.
2. استخرج رقم الصفحة المطبوع الظاهر في الهامش في detectedPrintedPageNumber (أو 0 إن لم يظهر).
3. استخرج المعادلات البارزة فقط (بحد أقصى 12 معادلة) في extractedFormulas.
4. لا تخترع نصوصاً أو أرقاماً غير ظاهرة؛ وإذا كانت الصفحة فارغة أو غير مقروءة اجعل isLegible: false و legibilityConfidence < 0.45 و extractedText: "".`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: resolvedMimeType,
                data: cleanBase64,
              }
            },
            { text: prompt }
          ]
        },
        config: {
          systemInstruction:
            'أنت محرك OCR مدرسي عراقي دقيق وسريع. أعد JSON مطابقاً للمخطط فقط دون إطالة أو تكرار، واجعل summary سطراً أو سطرين على الأكثر، وextractedFormulas بحد أقصى 12 معادلة مميزة.',
          responseMimeType: 'application/json',
          responseSchema: textbookOcrSchema,
        }
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 32000,
          [FALLBACK_GEMINI_MODEL]: 24000,
        },
      }
    );

    let result: any = {};
    try {
      result = JSON.parse(response.text?.trim() || '{}');
    } catch {
      result = {};
    }
    const confidence = Number(result.legibilityConfidence ?? 0);
    const extracted = String(result.extractedText || '').trim();
    const legible = Boolean(result.isLegible) && confidence >= 0.45 && extracted.length >= 3;
    const rawPrinted = Number(result.detectedPrintedPageNumber || 0);
    const detectedPrintedPageNumber =
      legible && Number.isFinite(rawPrinted) && rawPrinted >= 1 && rawPrinted <= 600
        ? rawPrinted
        : null;
    const extractedFormulas =
      legible && Array.isArray(result.extractedFormulas)
        ? result.extractedFormulas.map((f: any) => String(f || '').trim()).filter(Boolean).slice(0, 12)
        : [];

    return res.json({
      isLegible: legible,
      legibilityConfidence: Number.isFinite(confidence) ? confidence : 0,
      extractedText: legible ? extracted : '',
      heading: legible ? String(result.heading || '').trim() : '',
      summary: legible ? String(result.summary || '').trim() : '',
      detectedPrintedPageNumber,
      extractedFormulas,
      warningMessage: !legible
        ? (result.warningMessage || 'تعذر قراءة هذه الصفحة المصورة بوضوح كافٍ؛ يرجى رفع نسخة أوضح أو الإدخال اليدوي.')
        : (result.warningMessage || ''),
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    const isQuota = error?.status === 429 || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('resource_exhausted');
    const statusCode = isTimeout ? 504 : isQuota ? 429 : 500;
    console.warn(`Textbook OCR page ${isTimeout ? 'timeout' : 'error'}:`, msg || error);
    return res.status(statusCode).json({
      isLegible: false,
      legibilityConfidence: 0,
      extractedText: '',
      detectedPrintedPageNumber: null,
      extractedFormulas: [],
      warningMessage: isTimeout
        ? 'استغرق التعرف البصري (OCR) وقتاً أطول من المعتاد؛ يمكنك إعادة المحاولة على هذه الصفحة أو رفع نسخة أوضح.'
        : isQuota
        ? 'تم تجاوز حصة طلبات الذكاء الاصطناعي مؤقتاً؛ يرجى الانتظار قليلاً ثم إعادة المحاولة.'
        : 'تعذر إتمام التعرف البصري (OCR) على الصفحة حالياً.',
      error: 'تعذر إتمام التعرف البصري على الصفحة حالياً.',
    });
  }
});

// =========================================================================
// 13. AI Ministerial PDF + Model Solutions Extractor (Staff Only)
// =========================================================================

interface PdfExtractionInputFile {
  fileName: string;
  pdfBase64?: string;
  totalPages?: number;
  pagesSample?: Array<{
    pageNumber: number;
    text?: string;
    imageBase64?: string;
    mimeType?: string;
  }>;
}

async function appendPdfFileToMultimodalParts(
  parts: any[],
  label: string,
  fileInput: PdfExtractionInputFile | undefined,
  budget: { remainingBytes: number }
): Promise<string> {
  if (!fileInput || typeof fileInput !== 'object') return '';

  const {
    base64ToDocumentBuffer,
    createScannedPdfError,
    extractDocumentText,
  } = await import('../lib/documentTextExtractor');
  const {
    hasConfiguredVisionSupport,
    resolveAiProviderOrNull,
  } = await import('../services/aiClient');

  const isGroqNoVision = resolveAiProviderOrNull() === 'groq' && !hasConfiguredVisionSupport();
  const textChunks: string[] = [];
  const samples = Array.isArray(fileInput.pagesSample) ? fileInput.pagesSample : [];
  const sampleTextLines: string[] = [];
  for (const pg of samples.slice(0, 18)) {
    const pageNum = Number(pg?.pageNumber || 1);
    const pgText = String(pg?.text || '').trim().slice(0, 1600);
    if (pgText) {
      sampleTextLines.push(`[${label} - صفحة ${pageNum}]:\n${pgText}`);
    }
  }

  const rawPdfB64 =
    typeof fileInput.pdfBase64 === 'string'
      ? fileInput.pdfBase64.replace(/^data:[^;]+;base64,/i, '').trim()
      : '';
  const estPdfBytes = Math.floor((rawPdfB64.length * 3) / 4);
  const fileMime = String((fileInput as any).mimeType || 'application/pdf').toLowerCase();

  if (isGroqNoVision) {
    if (sampleTextLines.length > 0) {
      textChunks.push(`${label}: "${fileInput.fileName}" (نص مستخرج من الصفحات).`);
      textChunks.push(...sampleTextLines);
      return textChunks.join('\n\n');
    }
    if (rawPdfB64 && estPdfBytes > 20 && estPdfBytes <= budget.remainingBytes) {
      const buf = base64ToDocumentBuffer(rawPdfB64, Math.max(budget.remainingBytes, 1));
      const extracted = await extractDocumentText({
        buffer: buf,
        mimeType: fileMime,
        filename: fileInput.fileName,
      });
      if (extracted.isEmptyText) {
        if (extracted.format === 'pdf') throw createScannedPdfError();
      } else {
        budget.remainingBytes -= estPdfBytes;
        textChunks.push(
          `${label}: "${fileInput.fileName}" (${extracted.pageCount} صفحة، استخراج نصي مباشر).`
        );
        textChunks.push(extracted.text);
        return textChunks.join('\n\n');
      }
    }
    // No extractable text on Groq without vision model
    if (rawPdfB64 || samples.some((pg) => typeof pg?.imageBase64 === 'string' && pg.imageBase64.length > 50)) {
      throw createScannedPdfError();
    }
    return '';
  }

  if (rawPdfB64 && estPdfBytes > 20 && estPdfBytes <= budget.remainingBytes) {
    budget.remainingBytes -= estPdfBytes;
    parts.push({
      inlineData: {
        mimeType: fileMime || 'application/pdf',
        data: rawPdfB64,
      },
    });
    textChunks.push(`${label}: تم إرفاق ملف "${fileInput.fileName}" (${fileInput.totalPages || '؟'} صفحة).`);
  } else {
    textChunks.push(`${label}: "${fileInput.fileName}" (تم إرسال الصفحات/النصوص المستخرجة للتحليل).`);
  }

  textChunks.push(...sampleTextLines);
  for (const pg of samples.slice(0, 18)) {
    if (typeof pg?.imageBase64 === 'string' && pg.imageBase64.length > 50) {
      const match = pg.imageBase64.match(/^data:([^;]+);base64,(.+)$/i);
      const mime = match?.[1] || String(pg.mimeType || 'image/jpeg');
      const b64 = (match?.[2] || pg.imageBase64).trim();
      const imgBytes = Math.floor((b64.length * 3) / 4);
      if (imgBytes > 0 && imgBytes <= budget.remainingBytes) {
        budget.remainingBytes -= imgBytes;
        parts.push({
          inlineData: {
            mimeType: mime,
            data: b64,
          },
        });
      }
    }
  }

  return textChunks.join('\n\n');
}

const ministerialPdfExtractSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    documentSummary: { type: Type.STRING, description: 'Brief overview of the uploaded ministerial PDF(s)' },
    detectedYear: { type: Type.INTEGER, description: 'Detected exam year if stated in PDF, otherwise 0' },
    detectedRound: { type: Type.STRING, description: 'first, second, third, preliminary, or supplementary' },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumberLabel: { type: Type.STRING, description: 'e.g. س1 / أ or Q1-A' },
          year: { type: Type.INTEGER },
          round: { type: Type.STRING },
          marks: { type: Type.INTEGER },
          questionText: { type: Type.STRING, description: 'Complete math question text in Arabic with $...$ / $$...$$ LaTeX' },
          questionType: { type: Type.STRING, description: 'essay, multiple_choice, or numerical' },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctAnswer: { type: Type.STRING, description: 'Concise final mathematical answer in LaTeX' },
          solutionSteps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                math: { type: Type.STRING },
              },
              required: ['stepNumber', 'explanation', 'math'],
            },
          },
          fullSolution: { type: Type.STRING, description: 'Complete Markdown + KaTeX step-by-step official solution' },
          topic: { type: Type.STRING },
          suggestedChapterId: { type: Type.STRING },
          suggestedChapterTitle: { type: Type.STRING },
          suggestedLessonId: { type: Type.STRING },
          suggestedLessonTitle: { type: Type.STRING },
          difficulty: { type: Type.STRING, description: 'easy, medium, hard, or very_hard' },
          needsReview: { type: Type.BOOLEAN },
          extractionNotes: { type: Type.STRING },
        },
        required: [
          'questionText',
          'questionType',
          'correctAnswer',
          'fullSolution',
          'topic',
          'difficulty',
          'needsReview',
        ],
      },
    },
  },
  required: ['documentSummary', 'questions'],
};

aiLearningRouter.post('/ministerial/extract-pdf', requireRoles(staffRoles), async (req, res) => {
  try {
    const {
      questionsFile,
      solutionsFile,
      defaultYear,
      defaultRound = 'first',
      subjectName = 'الرياضيات',
      gradeLabel = 'السادس الإعدادي العلمي',
      availableChapters = [],
      availableLessons = [],
    } = req.body || {};

    if (!questionsFile && !solutionsFile) {
      return res.status(400).json({ error: 'يرجى إرفاق ملف PDF للأسئلة الوزارية أو الحلول النموذجية.' });
    }

    const ai = getAiClient();
    const parts: any[] = [];
    const budget = { remainingBytes: 17 * 1024 * 1024 };

    const qContext = await appendPdfFileToMultimodalParts(parts, 'ملف الأسئلة الوزارية', questionsFile, budget);
    const sContext = await appendPdfFileToMultimodalParts(parts, 'ملف الحلول النموذجية', solutionsFile, budget);

    if (parts.length === 0 && !qContext.trim() && !sContext.trim()) {
      return res.status(400).json({ error: 'الملفات المرفقة لا تحتوي على صفحات قابلة للقراءة.' });
    }

    const chaptersRef = Array.isArray(availableChapters)
      ? availableChapters.slice(0, 25).map((c: any) => `- id: "${c.id}" | title: "${c.title}"`).join('\n')
      : '';
    const lessonsRef = Array.isArray(availableLessons)
      ? availableLessons.slice(0, 60).map((l: any) => `- id: "${l.id}" | chapterId: "${l.chapterId || ''}" | title: "${l.title}"`).join('\n')
      : '';

    const prompt = `أنت خبير فحص وتوثيق الأسئلة الوزارية والحلول النموذجية لمادة ${subjectName} (${gradeLabel}) في العراق.
أمامك ملفات PDF (أو صفحات مستخرجة/مصورة منها) تحتوي على أسئلة وزارية و/أو حلولها النموذجية الكاملة:
${qContext ? `\n--- سياق الأسئلة ---\n${qContext}` : ''}
${sContext ? `\n--- سياق الحلول النموذجية ---\n${sContext}` : ''}

بيانات استرشادية:
- السنة الافتراضية: ${defaultYear || 'استخرجها من الورقة إن وُجدت'}
- الدور الافتراضي: ${defaultRound}

الفصول المتوفرة في المنصة (طابق IDs بدقة إن أمكن):
${chaptersRef || 'غير محددة'}

الدروس المتوفرة في المنصة:
${lessonsRef || 'غير محددة'}

المطلوب بدقة وأمانة علمية مطلقة (Zero Hallucination):
1. استخرج جميع الأسئلة الرياضية الموجودة فعلياً في الصفحات المرسلة بالترتيب (مع ترقيم الفرع مثل س1/أ، س2/ب) ولا تخترع أي سؤال غير موجود في المصدر.
2. إذا أُرفق ملف الحلول النموذجية مع الأسئلة، اربط كل سؤال بحله النموذجي الكامل خطوة بخطوة؛ وإذا ورد السؤال فقط بدون حل في الملف، اكتب الحل الرياضي الأكاديمي الدقيق خطوة بخطوة مع تفعيل needsReview: true وذكر ذلك في extractionNotes.
3. التزم حرفياً بكتابة كل معادلة رياضية معقدة (تكاملات، مشتقات، أعداد مركبة، قطوع مخروطية، معادلات تفاضلية، مصفوفات، متغيرات متعددة) بصيغة LaTeX صحيحة ($...$ و $$...$$).
4. حدد الدرجة (marks)، السنة، الدور (first/second/third/preliminary/supplementary)، الفصل والدرس الأقرب من القوائم أعلاه، والموضوع، ومستوى الصعوبة.

${MATH_LATEX_FORMATTING_RULES}`;

    parts.push({ text: prompt });

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'أنت محرك استخلاص للأسئلة الوزارية والحلول النموذجية في الرياضيات. التزم بالمصدر فقط وأعد JSON مطابقاً للمخطط مع معادلات LaTeX دقيقة ($...$ و $$...$$).',
          responseMimeType: 'application/json',
          responseSchema: ministerialPdfExtractSchema,
        },
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        thinkingLevel: ThinkingLevel.MEDIUM,
        fallbackThinkingLevel: ThinkingLevel.MINIMAL,
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 42000,
          [FALLBACK_GEMINI_MODEL]: 14000,
        },
      }
    );

    const parsed = JSON.parse(response.text?.trim() || '{}');
    const questions = Array.isArray(parsed.questions) ? parsed.questions : [];
    const fallbackYear = Number(parsed.detectedYear) || Number(defaultYear) || new Date().getFullYear();

    const normalizedQuestions = questions
      .filter((q: any) => q && typeof q.questionText === 'string' && q.questionText.trim().length > 0)
      .map((q: any) => {
        const steps = Array.isArray(q.solutionSteps) ? q.solutionSteps : [];
        const formattedSteps =
          steps.length > 0
            ? steps
                .map(
                  (st: any, idx: number) =>
                    `${Number(st.stepNumber || idx + 1)}. **${String(st.explanation || '').trim()}**\n$$\n${String(st.math || '').replace(/^\$+|\$+$/g, '').trim()}\n$$`
                )
                .join('\n\n')
            : '';

        const rawSolution = String(q.fullSolution || '').trim();
        const combinedSolution = rawSolution || formattedSteps || String(q.correctAnswer || '').trim();

        return {
          questionNumberLabel: String(q.questionNumberLabel || '').trim(),
          year: Number(q.year) > 1990 ? Number(q.year) : fallbackYear,
          round: String(q.round || parsed.detectedRound || defaultRound || 'first').trim(),
          marks: Number(q.marks) > 0 ? Number(q.marks) : 10,
          questionText: String(q.questionText).trim(),
          questionType: ['essay', 'multiple_choice', 'numerical'].includes(q.questionType)
            ? q.questionType
            : 'essay',
          options: Array.isArray(q.options) ? q.options.map((o: any) => String(o).trim()).filter(Boolean) : [],
          correctAnswer: String(q.correctAnswer || '').trim() || combinedSolution.slice(0, 120),
          solution: combinedSolution,
          solutionSteps: steps,
          topic: String(q.topic || 'الرياضيات الوزارية').trim(),
          suggestedChapterId: String(q.suggestedChapterId || '').trim(),
          suggestedChapterTitle: String(q.suggestedChapterTitle || '').trim(),
          suggestedLessonId: String(q.suggestedLessonId || '').trim(),
          suggestedLessonTitle: String(q.suggestedLessonTitle || '').trim(),
          difficulty: ['easy', 'medium', 'hard', 'very_hard'].includes(q.difficulty) ? q.difficulty : 'medium',
          needsReview: Boolean(q.needsReview),
          extractionNotes: String(q.extractionNotes || '').trim(),
        };
      });

    return res.json({
      documentSummary: String(parsed.documentSummary || '').trim(),
      detectedYear: fallbackYear,
      detectedRound: String(parsed.detectedRound || defaultRound || 'first'),
      totalExtracted: normalizedQuestions.length,
      questions: normalizedQuestions,
    });
  } catch (error: any) {
    if (error instanceof DocumentExtractionError) {
      return res.status(error.status).json(error.toJSONPayload());
    }
    if (error instanceof AiClientError) {
      if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      return res.status(error.status).json(error.toJSONPayload());
    }
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    console.error('Ministerial PDF extraction error:', msg || error);
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout
        ? 'استغرق تحليل ملف الأسئلة الوزارية وقتاً أطول من المتوقع؛ جرّب تحديد نطاق صفحات أصغر (مثلاً 4-6 صفحات في الدفعة).'
        : 'تعذر استخلاص الأسئلة الوزارية من PDF حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

// =========================================================================
// 14. AI Complete Math Lesson + Practice Questions Package from PDF / Textbook Pages
// =========================================================================

const generatedFlashcardDraftSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Concise flashcard title highlighting a rule or exam trap' },
    category: { type: Type.STRING, description: 'common_mistake | formula_trap | sign_error | must_remember_idea | exam_warning' },
    priority: { type: Type.STRING, description: 'high | medium | low' },
    shortExplanation: { type: Type.STRING },
    whyIsItWrong: { type: Type.STRING },
    howToAvoid: { type: Type.STRING },
    whatToRemember: { type: Type.STRING },
    formulaOrLatex: { type: Type.STRING },
  },
  required: ['title', 'category', 'priority', 'shortExplanation', 'whatToRemember'],
};

const pdfLessonPackageSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    suggestedLessonTitle: { type: Type.STRING },
    lessonDescription: { type: Type.STRING },
    printedPageStart: { type: Type.INTEGER },
    printedPageEnd: { type: Type.INTEGER },
    textbookExcerpt: { type: Type.STRING, description: 'Faithful curriculum excerpt & definitions from the textbook PDF with LaTeX' },
    structuredContent: contentStudioSchema,
    practiceQuestions: {
      type: Type.ARRAY,
      items: generatedQuestionSchema,
      description: 'Verified mathematical practice exercises derived from the uploaded textbook pages (not ministerial)',
    },
    generatedFlashcards: {
      type: Type.ARRAY,
      items: generatedFlashcardDraftSchema,
      description: '2 to 4 crisp exam-trap / must-remember flashcards linked to this lesson',
    },
  },
  required: ['suggestedLessonTitle', 'lessonDescription', 'textbookExcerpt', 'structuredContent', 'practiceQuestions'],
};

aiLearningRouter.post('/content-studio/generate-from-pdf', requireRoles(staffRoles), async (req, res) => {
  try {
    const {
      lessonTitle,
      chapterTitle,
      unitTitle,
      subjectName = 'الرياضيات',
      gradeLabel = 'السادس الإعدادي العلمي',
      pdfFile,
      textbookPages = [],
      matchedMinisterials = [],
      generatePracticeQuestionsCount = 4,
      generateFlashcards = true,
    } = req.body || {};

    const hasPages = Array.isArray(textbookPages) && textbookPages.length > 0;
    if (!pdfFile && !hasPages) {
      return res.status(400).json({
        error: 'يرجى اختيار صفحات من الكتاب المنهجي المفهرس أو رفع ملف PDF لبناء الدرس والأسئلة تلقائياً.',
      });
    }

    const ai = getAiClient();
    const parts: any[] = [];
    const budget = { remainingBytes: 17 * 1024 * 1024 };

    const pdfContext = pdfFile
      ? await appendPdfFileToMultimodalParts(parts, 'ملف الكتاب المنهجي (PDF / Word)', pdfFile, budget)
      : '';

    const indexedPagesText = hasPages
      ? textbookPages
          .slice(0, 16)
          .map((p: any) => `[صفحة الكتاب ${Number(p.printedPageNumber || p.pageNumber || 1)}${p.title ? ` — ${p.title}` : ''}]:\n${String(p.extractedText || '').slice(0, 2200)}`)
          .join('\n\n')
      : '';

    const ministerialsContext =
      Array.isArray(matchedMinisterials) && matchedMinisterials.length > 0
        ? matchedMinisterials
            .slice(0, 8)
            .map((m: any, idx: number) => {
              const tag = [m.year ? `${m.year}` : '', m.round ? `الدور ${m.round}` : ''].filter(Boolean).join(' - ');
              return `[سؤال وزاري حقيقي ${idx + 1}${tag ? ` (${tag})` : ''}]: ${String(m.questionText || '').slice(0, 600)}\nالحل النموذجي: ${String(m.solution || '').slice(0, 800)}`;
            })
            .join('\n\n')
        : '';

    const qCount = Math.min(8, Math.max(2, Number(generatePracticeQuestionsCount) || 4));

    const prompt = `أنت الخبير الأول في تأليف وهندسة مناهج مادة ${subjectName} (${gradeLabel}) لمنصة مِعيار.
أمامك محتوى حقيقي مستخرج من الكتاب الدراسي المنهجي (صفحات مفهرسة و/أو ملف PDF)${ministerialsContext ? ' مع أسئلة وزارية حقيقية مطابقة لهذا الدرس' : ''}:
${pdfContext ? `\n--- مصدر PDF ---\n${pdfContext}` : ''}
${indexedPagesText ? `\n--- صفحات الكتاب المنهجي ---\n${indexedPagesText}` : ''}
${ministerialsContext ? `\n--- الأسئلة الوزارية الحقيقية المرتبطة بهذا الدرس ---\n${ministerialsContext}` : ''}

معلومات التوجيه:
- عنوان الدرس المطلوب: ${lessonTitle || 'استنتجه بدقة من عنوان الموضوع الرئيسي في الصفحات المرفقة'}
- الفصل: ${chapterTitle || 'غير محدد'}
- الوحدة: ${unitTitle || 'غير محددة'}

${IRAQI_MASTER_TEACHER_PEDAGOGY}

المطلوب إنشاء حزمة تعليمية بصرية وتفاعلية كاملة للطالب انطلاقاً من صفحات الكتاب أعلاه${ministerialsContext ? ' والأسئلة الوزارية المرتبطة' : ''}:
1. suggestedLessonTitle و lessonDescription و printedPageStart و printedPageEnd.
2. textbookExcerpt: نص ملخص وأمين لتعريفات وقوانين وأمثلة الكتاب الظاهرة في المصدر مع صياغة كل المعادلات بـ LaTeX.
3. structuredContent: هيكل الدرس الذكي الكامل ويشمل:
   - executiveSummaryCards (3 إلى 5 بطاقات "الزبدة في 60 ثانية") + comparisonTable اختياري للمقارنة بين الحالات أو القوانين.
   - beforeYouStart، coreConcept، detailedExplanation المنظم بنقاط واضحة، formulas (مع "شوكت نستخدمه؟" و "الدليل بالسؤال").
   - workedExamples (3 أمثلة متدرجة: starter تمهيدي، textbook منهجي، ministerial_level تدريبي بمستوى وزاري — يُمنع اختلاق سنة أو دور وزاري). كل خطوة تتضمن stageLabel و mathLatex و whyIraqi و watchOut اختياري.
   - workedExample أساسي (للتوافق الخلفي).
   - ministerialTraps (خطأ شائع بـ LaTeX مقابل الحل الصحيح بـ LaTeX + القاعدة الذهبية) مستلهمة من فخاخ الكتاب/الوزاريات + commonMistakes.
   - examBlueprint (الدرجة المتوقعة، الدلالات في صيغة السؤال، شجرة القرار لاختيار الطريقة).
   - tryYourself، miniQuiz من سؤالين، و explanationLevels الأربعة.
4. practiceQuestions: عدد ${qCount} أسئلة تدريبية متدرجة الصعوبة ومبنية بدقة على أفكار هذه الصفحات (مع 4 خيارات منطقية، الإجابة الصحيحة، الحل التفصيلي خطوة بخطوة بـ KaTeX، تلميحات متدرجة، وفخ السؤال الشائع). تأكد أن جميعها تدريبية وليست منسوبة لسنوات وزارية وهمية.
${generateFlashcards ? '5. generatedFlashcards: عدد 2 إلى 4 بطاقات مراجعة ذكية لأهم القوانين والفخاخ الوزارية في هذا الدرس.' : ''}

${MATH_LATEX_FORMATTING_RULES}`;

    parts.push({ text: prompt });

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'أنت مهندس مناهج رياضيات متقدم وأستاذ سادس علمي عراقي متمكن. أعد JSON مطابقاً للمخطط فقط، مع معادلات رياضية دقيقة بصيغة KaTeX ($...$ و $$...$$)، وعدم اختلاق أي سنة أو دور وزاري غير مرفق.',
          responseMimeType: 'application/json',
          responseSchema: pdfLessonPackageSchema,
        },
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        thinkingLevel: ThinkingLevel.MEDIUM,
        fallbackThinkingLevel: ThinkingLevel.MINIMAL,
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 42000,
          [FALLBACK_GEMINI_MODEL]: 14000,
        },
      }
    );

    const parsed = JSON.parse(response.text?.trim() || '{}');
    const practiceQuestions = (Array.isArray(parsed.practiceQuestions) ? parsed.practiceQuestions : []).map(
      (q: any) => ({
        ...q,
        isAiGenerated: true,
        isMinisterial: false,
        practiceLabel: 'تدريبي بمستوى وزاري',
        verified: true,
        topic: String(parsed.suggestedLessonTitle || lessonTitle || chapterTitle || 'الرياضيات').trim(),
      })
    );

    const generatedFlashcards = Array.isArray(parsed.generatedFlashcards)
      ? parsed.generatedFlashcards
          .filter((c: any) => c && typeof c.title === 'string' && c.title.trim())
          .slice(0, 5)
          .map((c: any) => ({
            title: String(c.title).trim(),
            category: String(c.category || 'must_remember_idea').trim(),
            priority: ['high', 'medium', 'low'].includes(c.priority) ? c.priority : 'high',
            shortExplanation: String(c.shortExplanation || '').trim(),
            whyIsItWrong: String(c.whyIsItWrong || '').trim(),
            howToAvoid: String(c.howToAvoid || '').trim(),
            whatToRemember: String(c.whatToRemember || '').trim(),
            formulaOrLatex: String(c.formulaOrLatex || '').trim(),
          }))
      : [];

    return res.json({
      suggestedLessonTitle: String(parsed.suggestedLessonTitle || lessonTitle || 'درس رياضيات جديد').trim(),
      lessonDescription: String(parsed.lessonDescription || '').trim(),
      printedPageStart: Number(parsed.printedPageStart) > 0 ? Number(parsed.printedPageStart) : undefined,
      printedPageEnd: Number(parsed.printedPageEnd) > 0 ? Number(parsed.printedPageEnd) : undefined,
      textbookExcerpt: String(parsed.textbookExcerpt || '').trim(),
      structuredContent: normalizeStructuredContentOutput(parsed.structuredContent || null),
      practiceQuestions,
      generatedFlashcards,
    });
  } catch (error: any) {
    if (error instanceof DocumentExtractionError) {
      return res.status(error.status).json(error.toJSONPayload());
    }
    if (error instanceof AiClientError) {
      if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      return res.status(error.status).json(error.toJSONPayload());
    }
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    console.error('Content studio PDF package generation error:', msg || error);
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout
        ? 'استغرق بناء الدرس والأسئلة من PDF وقتاً أطول من المعتاد؛ جرّب تحديد نطاق صفحات أصغر (مثلاً 4-8 صفحات للدرس).'
        : 'تعذر بناء الدرس والأسئلة من المصدر حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

// =========================================================================
// 14b. Autonomous Curriculum Pipeline Blueprint (Chapter / Lesson Map)
// =========================================================================

const pipelineBlueprintSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    textbookSummary: { type: Type.STRING },
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          chapterTitle: { type: Type.STRING },
          suggestedChapterId: { type: Type.STRING },
          lessons: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                lessonTitle: { type: Type.STRING },
                suggestedLessonId: { type: Type.STRING },
                pageStart: { type: Type.INTEGER },
                pageEnd: { type: Type.INTEGER },
                keyTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                estimatedMinutes: { type: Type.INTEGER },
                difficulty: { type: Type.STRING, description: 'easy | medium | hard' },
              },
              required: ['lessonTitle', 'pageStart', 'pageEnd', 'keyTopics'],
            },
          },
        },
        required: ['chapterTitle', 'lessons'],
      },
    },
  },
  required: ['textbookSummary', 'chapters'],
};

aiLearningRouter.post('/pipeline/blueprint', requireRoles(staffRoles), async (req, res) => {
  try {
    const {
      pdfFile,
      textbookPages = [],
      availableChapters = [],
      availableLessons = [],
      subjectName = 'الرياضيات',
      gradeLabel = 'السادس الإعدادي العلمي',
    } = req.body || {};

    const hasPages = Array.isArray(textbookPages) && textbookPages.length > 0;
    if (!pdfFile && !hasPages) {
      return res.status(400).json({
        error: 'يرجى رفع فهرس أو صفحات الكتاب المنهجي أو اختيار كتاب مفهرس لتحليل الخارطة الدراسية.',
      });
    }

    const ai = getAiClient();
    const parts: any[] = [];
    const budget = { remainingBytes: 12 * 1024 * 1024 };

    const pdfContext = pdfFile
      ? await appendPdfFileToMultimodalParts(parts, 'ملف الكتاب المنهجي (PDF / Word)', pdfFile, budget)
      : '';

    const indexedText = hasPages
      ? textbookPages
          .slice(0, 60)
          .map((p: any) => `[صفحة ${Number(p.printedPageNumber || p.pageNumber || 1)}${p.title ? ` — ${p.title}` : ''}]: ${String(p.extractedText || '').slice(0, 400)}`)
          .join('\n')
      : '';

    const chaptersRef = Array.isArray(availableChapters)
      ? availableChapters.slice(0, 25).map((c: any) => `- id: "${c.id}" | title: "${c.title}"`).join('\n')
      : '';
    const lessonsRef = Array.isArray(availableLessons)
      ? availableLessons.slice(0, 80).map((l: any) => `- id: "${l.id}" | chapterId: "${l.chapterId || ''}" | title: "${l.title}"`).join('\n')
      : '';

    const prompt = `أنت محلل هيكلة مناهج مادة ${subjectName} (${gradeLabel}) في العراق.
مهمتك قراءة الصفحات/الفهرس المرفق وتقسيمه إلى خارطة فصول ودروس متسلسلة بنطاقات صفحات دقيقة لتشغيل المصنع الذكي المستقل:
${pdfContext ? `\n--- مصدر PDF ---\n${pdfContext}` : ''}
${indexedText ? `\n--- ملخص صفحات الكتاب المفهرسة ---\n${indexedText}` : ''}

الفصول الموجودة في المنصة (طابق suggestedChapterId إن تطابقت):
${chaptersRef || 'غير محددة'}

الدروس الموجودة في المنصة (طابق suggestedLessonId إن تطابقت):
${lessonsRef || 'غير محددة'}

القواعد الصارمة:
- استخدم أرقام الصفحات الحقيقية الظاهرة في المصدر فقط (لا تخترع صفحات غير موجودة).
- اجعل كل درس يغطي نطاقاً عملياً (عادةً من 2 إلى 8 صفحات) ليكون مناسباً للتوليد في دفعة واحدة.
- رتب الدروس منطقياً كما وردت في المنهج وأضف keyTopics دقيقة لكل درس.`;

    parts.push({ text: prompt });

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'أعد JSON مطابقاً للمخطط فقط بخارطة الفصول والدروس ونطاقات الصفحات الحقيقية.',
          responseMimeType: 'application/json',
          responseSchema: pipelineBlueprintSchema,
        },
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        thinkingLevel: ThinkingLevel.LOW,
        fallbackThinkingLevel: ThinkingLevel.MINIMAL,
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 38000,
          [FALLBACK_GEMINI_MODEL]: 14000,
        },
      }
    );

    const parsed = JSON.parse(response.text?.trim() || '{}');
    const chapters = (Array.isArray(parsed.chapters) ? parsed.chapters : []).map((ch: any) => ({
      chapterTitle: String(ch.chapterTitle || 'فصل دراسي').trim(),
      suggestedChapterId: String(ch.suggestedChapterId || '').trim(),
      lessons: (Array.isArray(ch.lessons) ? ch.lessons : []).map((l: any) => {
        const start = Math.max(1, Number(l.pageStart) || 1);
        const end = Math.max(start, Number(l.pageEnd) || start);
        return {
          lessonTitle: String(l.lessonTitle || 'درس جديد').trim(),
          suggestedLessonId: String(l.suggestedLessonId || '').trim(),
          pageStart: start,
          pageEnd: end,
          keyTopics: Array.isArray(l.keyTopics) ? l.keyTopics.map((t: any) => String(t).trim()).filter(Boolean) : [],
          estimatedMinutes: Math.max(10, Math.min(90, Number(l.estimatedMinutes) || 30)),
          difficulty: ['easy', 'medium', 'hard'].includes(l.difficulty) ? l.difficulty : 'medium',
        };
      }),
    }));

    return res.json({
      textbookSummary: String(parsed.textbookSummary || '').trim(),
      chapters,
    });
  } catch (error: any) {
    if (error instanceof DocumentExtractionError) {
      return res.status(error.status).json(error.toJSONPayload());
    }
    if (error instanceof AiClientError) {
      if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      return res.status(error.status).json(error.toJSONPayload());
    }
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    console.error('Pipeline blueprint error:', msg || error);
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout
        ? 'استغرق تحليل خارطة الكتاب وقتاً أطول من المعتاد؛ جرب تقليل عدد صفحات الفهرس.'
        : 'تعذر تحليل خارطة الفصول والدروس حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

// =========================================================================
// 15. AI Complex Equation Analyzer & Interactive Graph Spec (gemini-3.8-flash chain)
// =========================================================================

const equationAnalysisSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    summaryArabic: {
      type: Type.STRING,
      description: 'Concise Arabic summary of the mathematical problem and what the graph represents',
    },
    equations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Equation label or title in Arabic' },
          latex: { type: Type.STRING, description: 'Clean LaTeX representation without outer $$' },
          plotType: {
            type: Type.STRING,
            description: 'One of: cartesian_2d, parametric, polar, complex_plane, integral_area',
          },
          xMin: { type: Type.NUMBER },
          xMax: { type: Type.NUMBER },
          yMin: { type: Type.NUMBER },
          yMax: { type: Type.NUMBER },
          xLabel: { type: Type.STRING },
          yLabel: { type: Type.STRING },
          curves: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                label: { type: Type.STRING },
                kind: { type: Type.STRING, description: 'explicit, parametric, or polar' },
                expression: {
                  type: Type.STRING,
                  description: 'Safe math expression using x (for explicit, e.g. x^3 - 3*x + 2 or sqrt(4 - x^2)) or theta (for polar). Leave empty when parametric.',
                },
                xExpression: {
                  type: Type.STRING,
                  description: 'Parametric x(t) expression using variable t (e.g. 5*cos(t))',
                },
                yExpression: {
                  type: Type.STRING,
                  description: 'Parametric y(t) expression using variable t (e.g. 3*sin(t))',
                },
                tMin: { type: Type.NUMBER },
                tMax: { type: Type.NUMBER },
                color: { type: Type.STRING, description: 'Hex color e.g. #2563EB' },
                dashed: { type: Type.BOOLEAN },
              },
              required: ['id', 'label', 'kind', 'color'],
            },
          },
          integralShade: {
            type: Type.OBJECT,
            properties: {
              enabled: { type: Type.BOOLEAN },
              curveExpression: { type: Type.STRING },
              lowerExpression: { type: Type.STRING },
              fromX: { type: Type.NUMBER },
              toX: { type: Type.NUMBER },
              label: { type: Type.STRING },
            },
            required: ['enabled'],
          },
          keyPoints: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING, description: 'e.g. نهاية عظمى محلية or بؤرة القطع' },
                x: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
                kind: { type: Type.STRING, description: 'root, extremum, inflection, focus, vertex, asymptote_cross, point' },
              },
              required: ['label', 'x', 'y', 'kind'],
            },
          },
          asymptotes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                orientation: { type: Type.STRING, description: 'vertical or horizontal' },
                value: { type: Type.NUMBER },
                label: { type: Type.STRING },
              },
              required: ['orientation', 'value', 'label'],
            },
          },
          complexNumbers: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                re: { type: Type.NUMBER },
                im: { type: Type.NUMBER },
                color: { type: Type.STRING },
              },
              required: ['label', 're', 'im'],
            },
          },
          domainAndRange: { type: Type.STRING, description: 'Domain, range, and restrictions in Arabic with $...$ LaTeX' },
          symmetryAndBehavior: { type: Type.STRING, description: 'Symmetry, monotonicity, concavity, foci/axes, or Argand modulus/argument in Arabic with $...$' },
          commonMistakeWarning: { type: Type.STRING, description: 'Ministerial exam trap warning in Arabic' },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stepNumber: { type: Type.INTEGER },
                title: { type: Type.STRING },
                explanation: { type: Type.STRING, description: 'Detailed pedagogical explanation in Arabic with $...$ LaTeX' },
                formulaLatex: { type: Type.STRING, description: 'Clean LaTeX formula for this step without outer $$' },
              },
              required: ['stepNumber', 'title', 'explanation'],
            },
          },
        },
        required: [
          'title',
          'latex',
          'plotType',
          'xMin',
          'xMax',
          'yMin',
          'yMax',
          'curves',
          'keyPoints',
          'domainAndRange',
          'symmetryAndBehavior',
          'steps',
        ],
      },
    },
  },
  required: ['summaryArabic', 'equations'],
};

aiLearningRouter.post('/analyze-graph-equation', async (req, res) => {
  try {
    const {
      equation = '',
      pageText = '',
      pageNumber,
      textbookTitle = '',
      chapterTitle = '',
      imageBase64 = '',
      mimeType = 'image/png',
    } = req.body || {};

    const cleanEquation = String(equation || '').trim();
    const cleanPageText = String(pageText || '').trim();
    const cleanBase64 =
      typeof imageBase64 === 'string' && imageBase64.trim()
        ? (imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64.trim())
        : '';

    if (!cleanEquation && !cleanPageText && !cleanBase64) {
      return res.status(400).json({
        error: 'يرجى كتابة معادلة رياضية أو تحديد نص الصفحة أو تصوير صفحة الكتاب لتحليلها ورسمها.',
      });
    }

    const ai = getAiClient();
    const parts: any[] = [];

    if (cleanBase64 && cleanBase64.length < 7 * 1024 * 1024) {
      parts.push({
        inlineData: {
          mimeType: String(mimeType || 'image/png'),
          data: cleanBase64,
        },
      });
    }

    const prompt = `أنت أستاذ دكتور ومهندس رياضيات متقدم للمنهج العراقي (السادس الإعدادي العلمي وما يعادله).
المطلوب: استخراج أو تحليل المعادلات الرياضية المعقدة، شرح خطوات حلها ورسمها بالتفصيل الممل، وإرجاع بيانات رسم دقيقة 100% قابلة للتقييم الرياضي الآمن.

السياق المتوفر:
- الكتاب: ${textbookTitle || 'الكتاب المنهجي للرياضيات'}
${chapterTitle ? `- الفصل: ${chapterTitle}` : ''}
${pageNumber ? `- الصفحة: ${pageNumber}` : ''}
${cleanEquation ? `- المعادلة المطلوبة من المستخدم:\n"""\n${cleanEquation}\n"""` : ''}
${cleanPageText ? `- النص المستخرج من صفحة الكتاب:\n"""\n${cleanPageText.slice(0, 4000)}\n"""` : ''}

قواعد حاسمة لبناء تعابير الرسم (curves) لكي ترسم بدقة ولا تفشل أبداً:
1. إذا كانت الدالة صريحة مثل $y = x^3 - 3x + 2$ أو $f(x) = \\frac{x^2-1}{x+2}$ أو معادلة تفاضلية قابلة للحل:
   - اجعل \`plotType\` = \`"cartesian_2d"\` (أو \`"integral_area"\` إذا كانت المسألة حساب مساحة بالتكامل).
   - اجعل \`kind\` = \`"explicit"\` واكتب \`expression\` بصيغة قياسية صالحة للحساب البرمجي مثل: \`x^3 - 3*x + 2\` أو \`(x^2 - 1)/(x + 2)\` أو \`sin(x) + cos(2*x)\`.
   - الدوال والثوابت المسموحة فقط في \`expression\`, \`xExpression\`, \`yExpression\`:
     \`x\`, \`t\`, \`theta\`, \`pi\`, \`e\`, \`+\`, \`-\`, \`*\`, \`/\`, \`^\`, \`abs(...)\`, \`sqrt(...)\`, \`cbrt(...)\`, \`sin(...)\`, \`cos(...)\`, \`tan(...)\`, \`sec(...)\`, \`csc(...)\`, \`cot(...)\`, \`asin(...)\`, \`acos(...)\`, \`atan(...)\`, \`sinh(...)\`, \`cosh(...)\`, \`tanh(...)\`, \`ln(...)\`, \`log10(...)\`, \`exp(...)\`.
   - استخدم دائماً علامة الضرب الصريحة \`*\` مثل \`3*x\` وليس \`3x\`.
2. للقطوع المخروطية والدوائر والعلاقات الضمنية (القطع المكافئ، الناقص، الزائد، الدائرة):
   - الأفضل تمثيلها وسيطياً \`kind: "parametric"\` على الفترة \`tMin: 0, tMax: 6.283185\` (للقطع الناقص والدائرة، مثلاً \`xExpression: "5*cos(t)"\`, \`yExpression: "3*sin(t)"\`) أو \`tMin: -3, tMax: 3\` (للقطع المكافئ أو الزائد مثل \`xExpression: "4*cosh(t)"\`, \`yExpression: "3*sinh(t)"\` وفرع ثانٍ \`"-4*cosh(t)"\`), أو تقسيم الدائرة/القطع لفرعين صريحين \`sqrt(...)\` و \`-sqrt(...)\`.
   - أضف البؤرتين والرأسين والقطبين في \`keyPoints\` وخطوط التقارب في \`asymptotes\` إن وجدت.
3. للأعداد المركبة وديموافر وجذور الوحدة (شكل أرجاند):
   - اجعل \`plotType\` = \`"complex_plane"\` واملأ \`complexNumbers\` بالإحداثيات \`(re, im)\` (مثلاً \`z_1 = 1 + i\` -> \`re: 1, im: 1\`) وأضف دائرة نصف قطرها \`r\` كمنحنى وسيطي إن أمكن.
4. للمشتقات والتكاملات والحدود:
   - ارسم الدالة الأصلية والمشتقة (بخط متقطع \`dashed: true\`) أو ظلل المساحة تحت المنحنى عبر \`integralShade\` (\`enabled: true\`, \`fromX\`, \`toX\`).
5. إذا طلب المستخدم تحليل صفحة كاملة ولم يكتب معادلة محددة، استخرج أهم 1 إلى 3 معادلات/دوال رئيسية في الصفحة.
6. اكتب في \`steps\` خطوات رياضية معمقة ومتسلسلة (أوسع مجال، نقاط التقاطع، النهايات العظمى والصغرى، مناطق التقعر ونقاط الانقلاب، أو خطوات الحل الجبري/التكاملي) بالعربية الفصحى مع صيغ LaTeX سليمة.

${MATH_LATEX_FORMATTING_RULES}`;

    parts.push({ text: prompt });

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'أنت محرك تحليل ورسم معادلات رياضيات دقيقة. أعد JSON مطابقاً تماماً للمخطط فقط.',
          responseMimeType: 'application/json',
          responseSchema: equationAnalysisSchema,
        },
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        language: resolveRequestLanguage(req),
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 45000,
          [FALLBACK_GEMINI_MODEL]: 35000,
        },
      }
    );

    const parsed = JSON.parse(response.text?.trim() || '{}');
    return res.json({
      summaryArabic: String(parsed.summaryArabic || 'تم تحليل المعادلة وتجهيز خطوات الحل والرسم البياني.').trim(),
      equations: Array.isArray(parsed.equations) ? parsed.equations : [],
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    console.error('Analyze graph equation error:', msg || error);
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout
        ? 'استغرق تحليل المعادلة وقتاً أطول من المعتاد؛ يرجى تبسيط النص أو المحاولة مجدداً.'
        : 'تعذر تحليل المعادلة بالذكاء الاصطناعي حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});

// =========================================================================
// 16. AI Charts, Plots & Conceptual Diagrams Generator (gemini-3.8-flash chain)
// =========================================================================

const chartDiagramSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    chartCategory: {
      type: Type.STRING,
      description: 'One of: math_function, bar, line, area, pie, scatter, radar, flowchart, mindmap',
    },
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    explanationMarkdown: {
      type: Type.STRING,
      description: 'Clear Arabic pedagogical explanation with $...$ math if relevant',
    },
    insights: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 4 crisp takeaways or analytical notes in Arabic',
    },
    mathSpec: {
      type: Type.OBJECT,
      properties: {
        xMin: { type: Type.NUMBER },
        xMax: { type: Type.NUMBER },
        yMin: { type: Type.NUMBER },
        yMax: { type: Type.NUMBER },
        xLabel: { type: Type.STRING },
        yLabel: { type: Type.STRING },
        curves: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              label: { type: Type.STRING },
              kind: { type: Type.STRING, description: 'explicit, parametric, or polar' },
              expression: { type: Type.STRING },
              xExpression: { type: Type.STRING },
              yExpression: { type: Type.STRING },
              tMin: { type: Type.NUMBER },
              tMax: { type: Type.NUMBER },
              color: { type: Type.STRING },
              dashed: { type: Type.BOOLEAN },
            },
            required: ['id', 'label', 'kind', 'color'],
          },
        },
        keyPoints: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              kind: { type: Type.STRING },
            },
            required: ['label', 'x', 'y', 'kind'],
          },
        },
      },
      required: ['xMin', 'xMax', 'yMin', 'yMax', 'curves', 'keyPoints'],
    },
    statisticalSpec: {
      type: Type.OBJECT,
      properties: {
        xLabel: { type: Type.STRING },
        yLabel: { type: Type.STRING },
        series: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING, description: 'e.g. val1 or val2' },
              label: { type: Type.STRING, description: 'Arabic legend label' },
              color: { type: Type.STRING, description: 'Hex color e.g. #2563EB' },
            },
            required: ['key', 'label', 'color'],
          },
        },
        rows: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: 'Category label or X value label' },
              xNumeric: { type: Type.NUMBER, description: 'Numeric X for scatter plots' },
              val1: { type: Type.NUMBER },
              val2: { type: Type.NUMBER },
              val3: { type: Type.NUMBER },
            },
            required: ['name', 'val1'],
          },
        },
      },
      required: ['series', 'rows'],
    },
    diagramSpec: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: 'TB (top-to-bottom), LR (left-to-right), or RADIAL (mindmap)' },
        nodes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              label: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              tier: { type: Type.INTEGER, description: '0 for root/start, 1, 2, 3...' },
              nodeType: { type: Type.STRING, description: 'root, process, decision, formula, outcome' },
              color: { type: Type.STRING },
            },
            required: ['id', 'label', 'tier', 'nodeType'],
          },
        },
        edges: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              from: { type: Type.STRING },
              to: { type: Type.STRING },
              label: { type: Type.STRING },
            },
            required: ['from', 'to'],
          },
        },
      },
      required: ['direction', 'nodes', 'edges'],
    },
  },
  required: ['chartCategory', 'title', 'subtitle', 'explanationMarkdown', 'insights'],
};

aiLearningRouter.post('/generate-chart-diagram', async (req, res) => {
  try {
    const { prompt = '', preferredMode = 'auto' } = req.body || {};
    const cleanPrompt = String(prompt || '').trim();

    if (!cleanPrompt) {
      return res.status(400).json({ error: 'يرجى كتابة وصف الرسم البياني أو المخطط أو الدالة المطلوب إنشاؤها.' });
    }

    const ai = getAiClient();
    const fullPrompt = `أنت استوديو ذكي ومجاني متخصص بالرسوم البيانية والمخططات العلمية والرياضية والإحصائية والخرائط المفاهيمية.
طلب المستخدم:
"""
${cleanPrompt.slice(0, 4000)}
"""
الوضع المفضل: ${preferredMode} (إن كان auto فاختر الأنسب للطلب).

التعليمات الإلزامية بحسب نوع الرسم (chartCategory):
1. إذا كان الطلب يخص دالة أو منحنى رياضياً أو قطوعاً أو موجات فيزيائية (\`math_function\`):
   - املأ \`mathSpec\` بدقة مع تعابير رياضية صالحة للتقييم الآمن (\`x\`, \`t\`, \`theta\`, \`pi\`, \`e\`, \`sin\`, \`cos\`, \`tan\`, \`sqrt\`, \`abs\`, \`exp\`, \`ln\`, \`^\`, \`*\` صريحة مثل \`2*x\`).
2. إذا كان الطلب إحصائياً أو مقارنة أرقام/درجات/توزيعات (\`bar\`, \`line\`, \`area\`, \`pie\`, \`scatter\`, \`radar\`):
   - املأ \`statisticalSpec\`.
   - استخدم مفاتيح السلاسل \`val1\`, \`val2\`, \`val3\` حصراً في \`series\` وفي \`rows\` لتطابق البيانات بدقة (وللرسم الدائري \`pie\` استخدم سلسلة واحدة \`val1\` وأسماء القطاعات في \`name\`).
   - للرسم المبعثر \`scatter\` ضع القيمة الأفقية الرقمية في \`xNumeric\` والقيمة العمودية في \`val1\`.
3. إذا كان الطلب مخططاً انسيابياً أو خطوات حل خوارزمية أو خريطة ذهنية لموضوع علمي (\`flowchart\`, \`mindmap\`):
   - املأ \`diagramSpec\` بـ 5 إلى 14 عقدة (\`nodes\`) مترابطة منطقياً عبر \`edges\` بحيث تكون التسميات عربية واضحة ومختصرة وبمستويات (\`tier\`: 0 للجذر، 1، 2، 3...).
4. قدم 3-4 ملاحظات تحليلية (\`insights\`) وشرحاً واضحاً (\`explanationMarkdown\`).

${MATH_LATEX_FORMATTING_RULES}`;

    const response = await generateLearningAiWithFallback(
      ai,
      {
        contents: fullPrompt,
        config: {
          systemInstruction:
            'أنت محرك توليد رسوم بيانية ومخططات علمية دقيق. أعد JSON متوافقاً تماماً مع المخطط المطلوب فقط.',
          responseMimeType: 'application/json',
          responseSchema: chartDiagramSchema,
        },
      },
      {
        models: [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL],
        language: resolveRequestLanguage(req),
        perModelTimeoutMs: {
          [PRIMARY_GEMINI_MODEL]: 40000,
          [FALLBACK_GEMINI_MODEL]: 30000,
        },
      }
    );

    const parsed = JSON.parse(response.text?.trim() || '{}');
    return res.json(parsed);
  } catch (error: any) {
    const msg = String(error?.message || '');
    const isTimeout = msg.toLowerCase().includes('timeout');
    console.error('Generate chart/diagram error:', msg || error);
    return res.status(isTimeout ? 504 : 500).json({
      error: isTimeout
        ? 'استغرق توليد الرسم البياني وقتاً أطول من المتوقع؛ يرجى المحاولة مرة أخرى.'
        : 'تعذر توليد الرسم البياني أو المخطط حالياً. يرجى المحاولة مرة أخرى.',
    });
  }
});





