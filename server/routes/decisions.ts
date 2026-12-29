import express, { Response } from 'express';
import {
  authenticatePlatformUser,
  PlatformAuthenticatedRequest,
  requirePlatformRoles,
} from '../middleware/platformAuth';
import {
  DecisionsApiError,
  GEMINI_DECISION_MODEL,
  getDecisionsClient,
  mapDecisionsApiError,
} from '../lib/decisionsClient';
import type {
  ChoiceDecision,
  ClassifyQuestionResponse,
  EvaluateSolutionResponse,
  MathTopicCategory,
  NoulDecision,
  RecommendedNextStep,
  ScoreDecision,
  SolutionErrorCategory,
} from '../../shared/decisionTypes';

export const decisionsRouter = express.Router();

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB decoded ceiling

const SOLUTION_RUBRIC_CRITERIA = [
  'خطأ كلي أو لا توجد خطوات رياضية صحيحة (0 من 10).',
  'بداية بسيطة أو محاولة غير مكتملة مع خطأ مفاهيمي كبير (2.5 من 10).',
  'نصف الحل صحيح لكن توجد أخطاء حسابية أو خطوات ناقصة مؤثرة (5 من 10).',
  'الحل صحيح في معظمه مع خطأ طفيف في الإشارة أو التبسيط النهائي (7.5 من 10).',
  'حل وزاري كامل وصحيح ودقيق من البداية إلى النتيجة النهائية (10 من 10).',
];

const CLARITY_RUBRIC_CRITERIA = [
  'غير منظم أو يصعب تتبع الخطوات.',
  'مفهوم جزئياً مع تداخل في الخطوات.',
  'منظم بشكل جيد وواضح في أغلبه.',
  'مرتب ومنظم بمستوى مثالي يشبه الدفتر الوزاري النموذجي.',
];

const DIFFICULTY_RUBRIC_CRITERIA = [
  'سهل: تطبيق مباشر لقانون أو خطوة واحدة.',
  'متوسط: يحتاج خطوتين إلى ثلاث خطوات روتينية.',
  'صعب: يحتاج ربط أكثر من فكرة أو تبسيط متقدم.',
  'وزاري متقدم: مسألة مركبة أو سؤال تميز يحتاج تركيزاً عالياً.',
];

function stripDataUrlPrefix(raw: string): string {
  const s = raw.trim();
  const idx = s.indexOf(',');
  if (s.startsWith('data:') && idx >= 0) {
    return s.slice(idx + 1).trim();
  }
  return s;
}

function estimateBase64Bytes(b64: string): number {
  const len = b64.length;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((len * 3) / 4) - padding);
}

function formatNoul(answer: any): NoulDecision {
  const noul = typeof answer?.noul === 'number' ? answer.noul : 0;
  const confidence =
    typeof answer?.confidence === 'number' ? answer.confidence : Math.max(noul, 1 - noul);
  return {
    type: 'noul',
    noul: Number(noul.toFixed(4)),
    confidence: Number(confidence.toFixed(4)),
  };
}

function formatChoice<T extends string>(answer: any): ChoiceDecision<T> {
  const probs: Record<string, number> = {};
  if (answer?.probabilities && typeof answer.probabilities === 'object') {
    for (const [k, v] of Object.entries(answer.probabilities)) {
      if (typeof v === 'number') probs[k] = Number(v.toFixed(4));
    }
  }
  return {
    type: 'choice',
    choice: String(answer?.choice || '') as T,
    probabilities: probs,
    confidence: Number((typeof answer?.confidence === 'number' ? answer.confidence : 0).toFixed(4)),
  };
}

function formatScore(answer: any, criteria: string[]): ScoreDecision {
  const maxIndex = Math.max(1, criteria.length - 1);
  const rawScore = typeof answer?.score === 'number' ? answer.score : 0;
  const normalized = Math.max(0, Math.min(1, rawScore / maxIndex));
  const probs: Record<string, number> = {};
  let topLevelIndex = 0;
  let topLevelProbability = -1;

  if (answer?.probabilities && typeof answer.probabilities === 'object') {
    for (const [k, v] of Object.entries(answer.probabilities)) {
      if (typeof v === 'number') {
        probs[k] = Number(v.toFixed(4));
        if (v > topLevelProbability) {
          topLevelProbability = v;
          topLevelIndex = Number(k);
        }
      }
    }
  }

  const legend: Record<string, string> = {};
  if (answer?.legend && typeof answer.legend === 'object') {
    for (const [k, v] of Object.entries(answer.legend)) {
      legend[k] = String(v);
    }
  } else {
    criteria.forEach((label, idx) => {
      legend[String(idx)] = label;
    });
  }

  return {
    type: 'score',
    score: Number(rawScore.toFixed(3)),
    normalized: Number(normalized.toFixed(4)),
    scoreOutOf10: Number((normalized * 10).toFixed(1)),
    topLevelIndex,
    topLevelLabel: legend[String(topLevelIndex)] || criteria[topLevelIndex] || '',
    topLevelProbability: Number(Math.max(0, topLevelProbability).toFixed(4)),
    legend,
    probabilities: probs,
    confidence: Number((typeof answer?.confidence === 'number' ? answer.confidence : 0).toFixed(4)),
  };
}

decisionsRouter.post(
  '/evaluate-solution',
  authenticatePlatformUser,
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const questionText = String(req.body?.questionText || '').trim().slice(0, 4000);
    const studentWorkText = String(req.body?.studentWorkText || '').trim().slice(0, 6000);
    const rawImage = typeof req.body?.imageBase64 === 'string' ? stripDataUrlPrefix(req.body.imageBase64) : '';
    const imageMimeType = String(req.body?.imageMimeType || 'image/jpeg').trim().toLowerCase();

    if (!questionText) {
      return res.status(400).json({ error: 'يرجى إدخال نص السؤال الرياضي أولاً.' });
    }
    if (!studentWorkText && !rawImage) {
      return res.status(400).json({
        error: 'يرجى كتابة خطوات الحل أو إرفاق صورة لدفتر الحل.',
      });
    }

    if (rawImage) {
      if (!ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
        return res.status(400).json({
          error: 'صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WEBP.',
        });
      }
      if (estimateBase64Bytes(rawImage) > MAX_IMAGE_BYTES) {
        return res.status(400).json({
          error: 'حجم الصورة يتجاوز الحد المسموح (8 ميجابايت).',
        });
      }
    }

    try {
      const decisionsAi = getDecisionsClient();
      const inputBlocks: any[] = [
        {
          type: 'text',
          text: JSON.stringify({
            question: questionText,
            student_solution: studentWorkText || '(انظر الصورة المرفقة لدفتر الحل)',
          }) + '\n',
        },
      ];

      if (rawImage) {
        inputBlocks.push({
          type: 'image',
          data: rawImage,
          mime_type: imageMimeType,
          resolution: 'medium',
        });
      }

      const result = await decisionsAi.decisions.create({
        model: GEMINI_DECISION_MODEL,
        input: inputBlocks,
        questions: {
          has_valid_start: {
            type: 'noul',
            instructions:
              'Did the student begin solving `question` in `student_solution` using a mathematically valid method, theorem, or formula?',
            criteria: {
              true_description: 'The opening setup or chosen rule is mathematically appropriate for the problem.',
              false_description: 'The starting method is wrong, irrelevant, blank, or random guessing.',
            },
          },
          needs_prerequisite_rescue: {
            type: 'noul',
            instructions:
              'Does `student_solution` show a foundational algebraic, sign, fraction, factoring, or arithmetic prerequisite gap that needs a quick basics review?',
            criteria: {
              true_description: 'Contains a clear foundational gap (e.g. sign laws, basic factoring, fractions, powers, roots).',
              false_description: 'No foundational gap; solution is correct or only has a minor slip/advanced-topic gap.',
            },
          },
          error_category: {
            type: 'choice',
            instructions:
              'Which single category best describes the student work in `student_solution` for `question`?',
            criteria: {
              correct_solution: 'Solution is mathematically valid and reaches the right answer.',
              sign_or_arithmetic: 'Main error is a sign mistake, addition/multiplication slip, or arithmetic error.',
              formula_or_concept: 'Wrong theorem, rule, derivative/integral formula, or conceptual misunderstanding.',
              incomplete_steps: 'Good start or partial work, but stops before finishing the required answer.',
              misread_question: 'Solves a different question or ignores a condition/domain in `question`.',
              other: 'Blank, illegible, off-topic, or outside the above categories.',
            },
          },
          recommended_next_step: {
            type: 'choice',
            instructions:
              'Given the quality of `student_solution`, what single next study action helps the student most?',
            criteria: {
              advance_harder: 'Student mastered it; move to a harder ministerial-level problem.',
              try_twin_problem: 'Student mostly got it right or made a tiny slip; verify mastery with a twin problem.',
              show_micro_hint: 'Student is on the right path but stuck mid-way; reveal a short non-spoiling hint.',
              open_rescue_bridge: 'Student has a foundational gap; open the 3-minute prerequisite rescue bridge.',
              review_worked_solution: 'Student needs to study the complete step-by-step worked solution.',
            },
          },
          rubric_score: {
            type: 'score',
            instructions:
              'Score `student_solution` strictly against the Iraqi 6th-grade scientific math ministerial grading rubric for `question`.',
            criteria: SOLUTION_RUBRIC_CRITERIA,
          },
          step_clarity: {
            type: 'score',
            instructions:
              'How clearly structured and easy to follow are the steps in `student_solution`?',
            criteria: CLARITY_RUBRIC_CRITERIA,
          },
        },
      });

      if (!result.answers) {
        return res.status(400).json({
          error: 'تعذر إصدار قرار التقييم لهذا المدخل.',
          code: 'NO_ANSWERS',
          promptFeedback: (result as any).prompt_feedback || undefined,
        });
      }

      const payload: EvaluateSolutionResponse = {
        ok: true,
        model: GEMINI_DECISION_MODEL,
        totalOutputTokens: Number((result as any).usage?.total_output_tokens ?? 0),
        decisions: {
          has_valid_start: formatNoul(result.answers.has_valid_start),
          needs_prerequisite_rescue: formatNoul(result.answers.needs_prerequisite_rescue),
          error_category: formatChoice<SolutionErrorCategory>(result.answers.error_category),
          recommended_next_step: formatChoice<RecommendedNextStep>(result.answers.recommended_next_step),
          rubric_score: formatScore(result.answers.rubric_score, SOLUTION_RUBRIC_CRITERIA),
          step_clarity: formatScore(result.answers.step_clarity, CLARITY_RUBRIC_CRITERIA),
        },
      };

      return res.json(payload);
    } catch (err) {
      const mapped: DecisionsApiError = mapDecisionsApiError(err);
      console.error('[Decisions:evaluate-solution]', mapped.code, mapped.detail || mapped.message);
      return res.status(mapped.status).json({
        error: mapped.message,
        code: mapped.code,
        ...(mapped.detail ? { detail: mapped.detail } : {}),
      });
    }
  }
);

decisionsRouter.post(
  '/classify-question',
  authenticatePlatformUser,
  requirePlatformRoles(['admin', 'teacher']),
  async (req: PlatformAuthenticatedRequest, res: Response) => {
    const questionText = String(req.body?.questionText || '').trim().slice(0, 4000);
    const rawImage = typeof req.body?.imageBase64 === 'string' ? stripDataUrlPrefix(req.body.imageBase64) : '';
    const imageMimeType = String(req.body?.imageMimeType || 'image/jpeg').trim().toLowerCase();

    if (!questionText && !rawImage) {
      return res.status(400).json({ error: 'يرجى إدخال نص السؤال أو إرفاق صورة.' });
    }
    if (rawImage && !ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
      return res.status(400).json({ error: 'صيغة الصورة غير مدعومة.' });
    }
    if (rawImage && estimateBase64Bytes(rawImage) > MAX_IMAGE_BYTES) {
      return res.status(400).json({ error: 'حجم الصورة يتجاوز الحد المسموح (8 ميجابايت).' });
    }

    try {
      const decisionsAi = getDecisionsClient();
      const inputBlocks: any[] = [];
      if (questionText) {
        inputBlocks.push({ type: 'text', text: JSON.stringify({ question: questionText }) + '\n' });
      }
      if (rawImage) {
        inputBlocks.push({
          type: 'image',
          data: rawImage,
          mime_type: imageMimeType,
          resolution: 'low',
        });
      }

      const result = await decisionsAi.decisions.create({
        model: GEMINI_DECISION_MODEL,
        input: inputBlocks,
        questions: {
          is_ministerial_style: {
            type: 'noul',
            instructions:
              'Does this math problem match the wording, structure, and scope of the Iraqi 6th-grade scientific ministerial exam?',
            criteria: {
              true_description: 'Standard Iraqi ministerial phrasing and curriculum topic.',
              false_description: 'Non-curriculum topic, informal chat, or incomplete snippet.',
            },
          },
          has_sufficient_info: {
            type: 'noul',
            instructions:
              'Does the problem statement contain all required numbers, equations, and instructions to be solved unambiguously?',
            criteria: {
              true_description: 'Complete and solvable as stated.',
              false_description: 'Missing data, cut-off equation, or ambiguous question.',
            },
          },
          topic_category: {
            type: 'choice',
            instructions: 'Which Iraqi 6th-grade scientific mathematics chapter does this question belong to?',
            criteria: {
              complex_numbers: 'الأعداد المركبة، ديموافر، الجذور التربيعية والتكعيبية، المعادلة التربيعية في C.',
              conic_sections: 'القطوع المخروطية (المكافئ، الناقص، الزائد).',
              differentiation: 'التفاضل، المشتقات، المعدلات المرتبطة، مبرهنة رول، القيمة المتوسطة، رسم الدوال، التطبيقات.',
              integration: 'التكامل غير المحدد والمحدد، المساحات، الحجوم الدورانية، اللوغاريتم الطبيعي.',
              differential_equations: 'المعادلات التفاضلية الاعتيادية وفصل المتغيرات والمتجانسة.',
              geometry_3d: 'الهندسة الفضائية والمبرهنات والزوايا الزوجية.',
              other: 'خارج هذه الفصول أو سؤال عام.',
            },
          },
          difficulty_score: {
            type: 'score',
            instructions: 'Rate the difficulty level of this question for a 6th-grade scientific student.',
            criteria: DIFFICULTY_RUBRIC_CRITERIA,
          },
        },
      });

      if (!result.answers) {
        return res.status(400).json({
          error: 'تعذر تصنيف السؤال حالياً.',
          code: 'NO_ANSWERS',
          promptFeedback: (result as any).prompt_feedback || undefined,
        });
      }

      const payload: ClassifyQuestionResponse = {
        ok: true,
        model: GEMINI_DECISION_MODEL,
        totalOutputTokens: Number((result as any).usage?.total_output_tokens ?? 0),
        decisions: {
          is_ministerial_style: formatNoul(result.answers.is_ministerial_style),
          has_sufficient_info: formatNoul(result.answers.has_sufficient_info),
          topic_category: formatChoice<MathTopicCategory>(result.answers.topic_category),
          difficulty_score: formatScore(result.answers.difficulty_score, DIFFICULTY_RUBRIC_CRITERIA),
        },
      };

      return res.json(payload);
    } catch (err) {
      const mapped: DecisionsApiError = mapDecisionsApiError(err);
      console.error('[Decisions:classify-question]', mapped.code, mapped.detail || mapped.message);
      return res.status(mapped.status).json({
        error: mapped.message,
        code: mapped.code,
        ...(mapped.detail ? { detail: mapped.detail } : {}),
      });
    }
  }
);
