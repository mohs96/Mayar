import { Type } from '@google/genai';
import { generateContentWithAutoDiscovery } from './geminiClient';
import type {
  PrerequisiteRescueCard,
  PrerequisiteSkillId,
} from '../../shared/rescueAndExamTypes';

type StaticSkillId = Exclude<PrerequisiteSkillId, 'custom_ai'>;

/**
 * Deterministic, mathematically verified Iraqi 6th Scientific Math Prerequisite Registry.
 * Serves instant 3-minute rescue cards with ZERO AI latency and ZERO hallucination.
 */
export const PREREQUISITE_REGISTRY: Record<StaticSkillId, PrerequisiteRescueCard> = {
  signs_and_powers: {
    skillId: 'signs_and_powers',
    titleAr: 'الإشارات والأسس وترتيب العمليات',
    estimatedMinutes: 3,
    whyNeededAr: 'أكثر سبب لخسارة درجات مجانية في الوزاري هو خطأ إشارة عند التربيع أو فك الأقواس.',
    coreRuleMarkdown:
      'السالب تحت **الأقواس** مع أس زوجي يتحول إلى موجب، أما بدونه فيبقى سالباً. وعند ضرب القوس بسالب تُعكس **جميع** إشارات الحدود داخله.',
    coreRuleLatex: '(-a)^2 = a^2, \\quad -a^2 = -(a^2), \\quad -(x - y) = -x + y',
    memoryTrickAr: 'تذكّر: القوس «يحمي» السالب من الخارج — إذا القوة خارج القوس تشمله، وإذا لا فالأس للرقم فقط!',
    workedExample: {
      problemLatex: '-3^2 + (-2)^3 - (4 - x)',
      steps: [
        { labelAr: 'احسب الأسس بدقة', mathLatex: '-9 + (-8) - 4 + x' },
        { labelAr: 'اجمع الحدود الثابتة', mathLatex: 'x - 21' },
      ],
    },
    drills: [
      {
        id: 'sp-1',
        statement: 'ما ناتج $-4^2 + (-3)^2$؟',
        options: ['$-7$', '$25$', '$7$', '$-25$'],
        correctOptionIndex: 0,
        explanationAr: 'لأن $-4^2 = -16$ (السالب خارج الأس) بينما $(-3)^2 = 9$، والمجموع $-16 + 9 = -7$.',
      },
      {
        id: 'sp-2',
        statement: 'بسّط المقدار $2x - (5 - 3x)$:',
        options: ['$5x - 5$', '$-x - 5$', '$5x + 5$', '$-x + 5$'],
        correctOptionIndex: 0,
        explanationAr: 'ندخل السالب على جميع حدود القوس: $2x - 5 + 3x = 5x - 5$.',
      },
    ],
  },
  factoring_and_identities: {
    skillId: 'factoring_and_identities',
    titleAr: 'التحليل والمتطابقات (الفرق بين مربعين والتجربة)',
    estimatedMinutes: 3,
    whyNeededAr: 'تحتاجها في أغلب معادلات الدرجة الثانية وحلول $x, y$ وتبسيط الكسور والتكامل.',
    coreRuleMarkdown:
      'افتح قوسين للفرق بين مربعين، وتذكّر **الحد الأوسط** عند فك مربع الحدين! ولا تنسَ في الأعداد المركبة أن $x^2 + a^2 = (x - ai)(x + ai)$.',
    coreRuleLatex: '(a \\pm b)^2 = a^2 \\pm 2ab + b^2, \\quad a^2 - b^2 = (a - b)(a + b)',
    memoryTrickAr: 'مربع الحدين يُعطي **ثلاثة** حدود دائماً — لا تنسَ «ضعف الأول في الثاني»!',
    workedExample: {
      problemLatex: 'x^2 - 5x + 6 = 0',
      steps: [
        { labelAr: 'عددان ضربهما 6 ومجموعهما -5', mathLatex: '(x - 2)(x - 3) = 0' },
        { labelAr: 'أما أو', mathLatex: 'x = 2 \\quad \\text{أو} \\quad x = 3' },
      ],
    },
    drills: [
      {
        id: 'fi-1',
        statement: 'ما مفكوك $(x - 3)^2$؟',
        options: ['$x^2 - 6x + 9$', '$x^2 - 9$', '$x^2 + 6x + 9$', '$x^2 - 3x + 9$'],
        correctOptionIndex: 0,
        explanationAr: 'مربع الأول $- 2\\times الأول\\times الثاني +$ مربع الثاني $= x^2 - 6x + 9$.',
      },
      {
        id: 'fi-2',
        statement: 'حلّل $x^2 + 9$ في الأعداد المركبة:',
        options: ['$(x - 3i)(x + 3i)$', '$(x + 3)^2$', '$(x - 3)^2$', 'لا يتحلل'],
        correctOptionIndex: 0,
        explanationAr: 'نحوّل $+9$ إلى $-9i^2$ ثم نطبق فرق المربعين: $(x - 3i)(x + 3i)$.',
      },
    ],
  },
  quadratic_formula: {
    skillId: 'quadratic_formula',
    titleAr: 'قانون الدستور والمميّز (المعادلة التربيعية)',
    estimatedMinutes: 3,
    whyNeededAr: 'المفتاح المضمون لحل أي معادلة تربيعية في $\\mathbb{R}$ أو $\\mathbb{C}$ إذا لم تتحلل بالتجربة.',
    coreRuleMarkdown:
      'رتّب المعادلة بالصيغة $ax^2 + bx + c = 0$ وحدّد المعاملات مع **إشاراتها** قبل التعويض في القانون.',
    coreRuleLatex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    memoryTrickAr: 'لا تنسَ إشارة $\\pm$ أبداً — وإذا كان ما تحت الجذر سالباً في المركبة أخرج $i$ أو أوجد الجذور التربيعية!',
    workedExample: {
      problemLatex: 'x^2 - 4x + 5 = 0',
      steps: [
        { labelAr: 'تحديد المعاملات', mathLatex: 'a=1,\\; b=-4,\\; c=5' },
        { labelAr: 'التعويض في الدستور', mathLatex: 'x = \\frac{4 \\pm \\sqrt{16 - 20}}{2} = \\frac{4 \\pm 2i}{2} = 2 \\pm i' },
      ],
    },
    drills: [
      {
        id: 'qf-1',
        statement: 'في المعادلة $2x^2 - 5x - 3 = 0$، ما قيمة $-b$؟',
        options: ['$5$', '$-5$', '$2$', '$-3$'],
        correctOptionIndex: 0,
        explanationAr: 'بما أن $b = -5$ فإن $-b = -(-5) = 5$.',
      },
      {
        id: 'qf-2',
        statement: 'كم جذراً للمعادلة $x^2 + 4 = 0$ في $\\mathbb{C}$؟',
        options: ['جذران: $\\pm 2i$', 'جذر واحد: $2i$', 'لا يوجد جذور', 'جذران: $\\pm 2$'],
        correctOptionIndex: 0,
        explanationAr: '$x^2 = -4 \\Rightarrow x = \\pm \\sqrt{-4} = \\pm 2i$.',
      },
    ],
  },
  complex_i_powers: {
    skillId: 'complex_i_powers',
    titleAr: 'قوى الوحدة التخيلية $i$',
    estimatedMinutes: 3,
    whyNeededAr: 'الأساس الأول في الفصل الأول (الأعداد المركبة) وتتكرر كثيراً في أسئلة الوزاري.',
    coreRuleMarkdown:
      'قسم الأس على **4** وخذ **باقي القسمة** فقط، لأن قوى $i$ تتكرر في دورة رباعية ثابتة.',
    coreRuleLatex: 'i^1 = i, \\quad i^2 = -1, \\quad i^3 = -i, \\quad i^4 = 1',
    memoryTrickAr: 'باقي 0 = $1$، باقي 1 = $i$، باقي 2 = $-1$، باقي 3 = $-i$! وإذا كان الأس سالباً اضربه في $i$ بأس من مضاعفات 4 أكبر منه.',
    workedExample: {
      problemLatex: 'i^{27}',
      steps: [
        { labelAr: 'اقسم 27 على 4', mathLatex: '27 = 4(6) + 3' },
        { labelAr: 'اعتمد الباقي فقط', mathLatex: 'i^{27} = i^3 = -i' },
      ],
    },
    drills: [
      {
        id: 'ci-1',
        statement: 'ما قيمة $i^{18}$؟',
        options: ['$-1$', '$1$', '$i$', '$-i$'],
        correctOptionIndex: 0,
        explanationAr: 'باقي قسمة $18$ على $4$ هو $2$، إذن $i^{18} = i^2 = -1$.',
      },
      {
        id: 'ci-2',
        statement: 'ما قيمة $i^{40}$؟',
        options: ['$1$', '$-1$', '$i$', '$-i$'],
        correctOptionIndex: 0,
        explanationAr: '$40$ يقبل القسمة على $4$ بدون باقٍ، إذن $i^{40} = 1$.',
      },
    ],
  },
  conjugate_division: {
    skillId: 'conjugate_division',
    titleAr: 'القسمة بالمرافق للأعداد المركبة',
    estimatedMinutes: 3,
    whyNeededAr: 'لتحويل أي كسر مركب إلى الصيغة العادية $a + bi$ التي يُحاسب عليها المصحح الوزاري.',
    coreRuleMarkdown:
      'اضرب البسط والمقام في **مرافق المقام** (عكس إشارة الجزء التخيلي فقط!). وناتج ضرب العدد في مرافقه دائماً عدد حقيقي موجب.',
    coreRuleLatex: '(a + bi)(a - bi) = a^2 + b^2',
    memoryTrickAr: 'انتبه: $(a+bi)(a-bi) = a^2 + b^2$ **بالزائد** وليس بالناقص لأن $i^2 = -1$!',
    workedExample: {
      problemLatex: '\\frac{2 + i}{1 - i}',
      steps: [
        { labelAr: 'اضرب في مرافق المقام (1+i)', mathLatex: '\\frac{(2+i)(1+i)}{1^2 + 1^2}' },
        { labelAr: 'بسّط البسط واكتب بالصيغة العادية', mathLatex: '\\frac{2 + 2i + i + i^2}{2} = \\frac{1 + 3i}{2} = \\frac{1}{2} + \\frac{3}{2}i' },
      ],
    },
    drills: [
      {
        id: 'cd-1',
        statement: 'ما ناتج $(3 + 2i)(3 - 2i)$؟',
        options: ['$13$', '$5$', '$9 - 4i$', '$13i$'],
        correctOptionIndex: 0,
        explanationAr: '$a^2 + b^2 = 3^2 + 2^2 = 9 + 4 = 13$.',
      },
      {
        id: 'cd-2',
        statement: 'ما مرافق العدد $-4 + 5i$؟',
        options: ['$-4 - 5i$', '$4 + 5i$', '$4 - 5i$', '$5 - 4i$'],
        correctOptionIndex: 0,
        explanationAr: 'نعكس إشارة الجزء التخيلي فقط ونبقي الحقيقي كما هو: $-4 - 5i$.',
      },
    ],
  },
  trig_special_angles: {
    skillId: 'trig_special_angles',
    titleAr: 'نسب الزوايا الخاصة ($\\frac{\\pi}{6}, \\frac{\\pi}{4}, \\frac{\\pi}{3}$)',
    estimatedMinutes: 3,
    whyNeededAr: 'ضرورية في مبرهنة ديموافر والمقياس والسعة والتكامل المثلثي.',
    coreRuleMarkdown:
      'احفظ الزوايا الثلاث الأساسية بدقة بالراديان والدرجات لتجنّب تبديل $\\sin$ و $\\cos$ تحت ضغط الامتحان.',
    coreRuleLatex:
      '\\sin\\frac{\\pi}{6}=\\frac{1}{2},\\; \\cos\\frac{\\pi}{6}=\\frac{\\sqrt{3}}{2},\\; \\sin\\frac{\\pi}{4}=\\cos\\frac{\\pi}{4}=\\frac{1}{\\sqrt{2}}',
    memoryTrickAr: 'تذكّر: **30** ($\pi/6$) يبدأ $\sin$ لها بالنصف $\frac{1}{2}$، و**60** ($\pi/3$) تعكسها فيكون $\cos$ لها هو $\frac{1}{2}$!',
    workedExample: {
      problemLatex: '\\cos\\frac{\\pi}{3} + i\\sin\\frac{\\pi}{3}',
      steps: [
        { labelAr: 'عوّض عن الزاوية 60°', mathLatex: '\\frac{1}{2} + \\frac{\\sqrt{3}}{2}i' },
      ],
    },
    drills: [
      {
        id: 'ts-1',
        statement: 'ما قيمة $\\sin\\frac{\\pi}{3}$؟',
        options: ['$\\frac{\\sqrt{3}}{2}$', '$\\frac{1}{2}$', '$\\frac{1}{\\sqrt{2}}$', '$1$'],
        correctOptionIndex: 0,
        explanationAr: 'الزاوية $\\frac{\\pi}{3} = 60^\\circ$ وجيبها $\\frac{\\sqrt{3}}{2}$.',
      },
      {
        id: 'ts-2',
        statement: 'إذا كان $\\cos\\theta = \\frac{1}{2}$ و $\\theta$ في الربع الأول فما $\\theta$؟',
        options: ['$\\frac{\\pi}{3}$', '$\\frac{\\pi}{6}$', '$\\frac{\\pi}{4}$', '$\\frac{\\pi}{2}$'],
        correctOptionIndex: 0,
        explanationAr: 'جيب تمام $60^\\circ$ ($\frac{\\pi}{3}$) يساوي $\\frac{1}{2}$.',
      },
    ],
  },
  unit_circle_quadrants: {
    skillId: 'unit_circle_quadrants',
    titleAr: 'إشارات الأرباع الأربعة وزاوية الإسناد',
    estimatedMinutes: 3,
    whyNeededAr: 'الخطأ في الربع يغيّر السعة $\\theta$ في ديموافر ويُفقدك درجة السؤال كاملة.',
    coreRuleMarkdown:
      'حدّد الربع من إشارتي $(x, y) = (\\cos\\theta, \\sin\\theta)$ أولاً، ثم احسب زاوية الإسناد **موجبة دائماً** في الربع الأول.',
    coreRuleLatex:
      'Q_1: \\alpha,\\quad Q_2: \\pi - \\alpha,\\quad Q_3: \\pi + \\alpha,\\quad Q_4: 2\\pi - \\alpha',
    memoryTrickAr: 'العبارة الشهيرة: **الكل — جيب — ظل — جتا** (الربع 1 الكل موجب، 2 الجيب موجب، 3 الظل موجب، 4 الجتا موجب).',
    workedExample: {
      problemLatex: 'z = -1 + \\sqrt{3}i',
      steps: [
        { labelAr: 'الإشارات (-, +) إذن الربع الثاني', mathLatex: '\\alpha = \\frac{\\pi}{3}' },
        { labelAr: 'قاعدة الربع الثاني', mathLatex: '\\theta = \\pi - \\frac{\\pi}{3} = \\frac{2\\pi}{3}' },
      ],
    },
    drills: [
      {
        id: 'uq-1',
        statement: 'إذا كانت $\\cos\\theta < 0$ و $\\sin\\theta < 0$ ففي أي ربع تقع $\\theta$؟',
        options: ['الربع الثالث', 'الربع الثاني', 'الربع الرابع', 'الربع الأول'],
        correctOptionIndex: 0,
        explanationAr: 'الإشارتان $(-,-)$ تعنيان الربع الثالث حيث $\\theta = \\pi + \\alpha$.',
      },
      {
        id: 'uq-2',
        statement: 'زاوية الإسناد $\\frac{\\pi}{6}$ في الربع الرابع تصبح:',
        options: ['$\\frac{11\\pi}{6}$', '$\\frac{5\\pi}{6}$', '$\\frac{7\\pi}{6}$', '$\\frac{4\\pi}{3}$'],
        correctOptionIndex: 0,
        explanationAr: 'في الربع الرابع: $2\\pi - \\frac{\\pi}{6} = \\frac{11\\pi}{6}$.',
      },
    ],
  },
  trig_identities: {
    skillId: 'trig_identities',
    titleAr: 'المتطابقات المثلثية الذهبية (وضعف الزاوية)',
    estimatedMinutes: 3,
    whyNeededAr: 'العمود الفقري لتبسيط التكاملات المثلثية ومعادلات التفاضل.',
    coreRuleMarkdown:
      'أكثر 3 متطابقات استخداماً في الوزاري هي المتطابقة الفيثاغورية وقانوني **تحويل التربيع لنصف القوة**.',
    coreRuleLatex:
      '\\sin^2 x + \\cos^2 x = 1, \\quad \\sin^2 x = \\frac{1 - \\cos 2x}{2}, \\quad \\cos^2 x = \\frac{1 + \\cos 2x}{2}',
    memoryTrickAr: 'عند تكامل $\\cos^2 x$ استخدم **الزائد**، وعند تكامل $\\sin^2 x$ استخدم **الناقص**!',
    workedExample: {
      problemLatex: '\\sin 2x = 2\\sin x\\cos x',
      steps: [
        { labelAr: 'تطبيق في التبسيط', mathLatex: '(\\sin x + \\cos x)^2 = 1 + \\sin 2x' },
      ],
    },
    drills: [
      {
        id: 'ti-1',
        statement: 'ما المكافئ الصحيح لـ $\\cos^2 x$؟',
        options: ['$\\frac{1 + \\cos 2x}{2}$', '$\\frac{1 - \\cos 2x}{2}$', '$1 + \\sin^2 x$', '$2\\cos 2x$'],
        correctOptionIndex: 0,
        explanationAr: 'قانون ضعف الزاوية للجتا يحتوي على إشارة $+$ دائماً.',
      },
      {
        id: 'ti-2',
        statement: 'ما ناتج $1 - \\sin^2 x$؟',
        options: ['$\\cos^2 x$', '$\\tan^2 x$', '$-\\cos^2 x$', '$\\sec^2 x$'],
        correctOptionIndex: 0,
        explanationAr: 'من المتطابقة الذهبية $\\sin^2 x + \\cos^2 x = 1$.',
      },
    ],
  },
  fractions_and_radicals: {
    skillId: 'fractions_and_radicals',
    titleAr: 'تبسيط الكسور وتوحيد المقامات والجذور',
    estimatedMinutes: 3,
    whyNeededAr: 'أخطاء جمع الكسور واختصار المجاميع في البسط والمقام تتسبب في ضياع درجات الحل الصحيح.',
    coreRuleMarkdown:
      'لا يجوز الاختصار بين **الحدود المفصولة بزائد أو ناقص** — الاختصار مسموح فقط للعوامل المضروبة بعد التحليل.',
    coreRuleLatex: '\\frac{a}{b} + \\frac{c}{d} = \\frac{ad + bc}{bd}, \\quad \\sqrt{a \\cdot b} = \\sqrt{a}\\sqrt{b}',
    memoryTrickAr: 'تحذير: $\\sqrt{a^2 + b^2} \\neq a + b$ أبداً! الجذر **لا يتوزع** على الجمع أو الطرح.',
    workedExample: {
      problemLatex: '\\frac{1}{2} + \\frac{2}{3}',
      steps: [
        { labelAr: 'وحّد المقام على 6', mathLatex: '\\frac{3 + 4}{6} = \\frac{7}{6}' },
      ],
    },
    drills: [
      {
        id: 'fr-1',
        statement: 'ما ناتج $\\frac{1}{2} - \\frac{1}{3}$؟',
        options: ['$\\frac{1}{6}$', '$\\frac{1}{1}$', '$0$', '$\\frac{5}{6}$'],
        correctOptionIndex: 0,
        explanationAr: 'بتوحيد المقام على $6$: $\\frac{3 - 2}{6} = \\frac{1}{6}$.',
      },
      {
        id: 'fr-2',
        statement: 'هل $\\sqrt{9 + 16} = 3 + 4$؟',
        options: ['خطأ، الجواب $5$', 'صحيح، الجواب $7$', 'خطأ، الجواب $25$', 'خطأ، الجواب $12$'],
        correctOptionIndex: 0,
        explanationAr: 'نجمع أولاً داخل الجذر: $\\sqrt{25} = 5$.',
      },
    ],
  },
  derivative_rules: {
    skillId: 'derivative_rules',
    titleAr: 'قواعد الاشتقاق الأساسية وقاعدة السلسلة',
    estimatedMinutes: 3,
    whyNeededAr: 'المدخل الإجباري للفصل الثالث (التفاضل) والمعدلات الزمنية والتقريب والنهايات.',
    coreRuleMarkdown:
      'أنزل الأس واطرح منه 1، ولا تنسَ في **قاعدة السلسلة** أن تضرب في **مشتقة داخل القوس** في النهاية!',
    coreRuleLatex: '\\frac{d}{dx}[(f(x))^n] = n(f(x))^{n-1} \\cdot f\'(x)',
    memoryTrickAr: 'مشتقة أي دالة تبدأ بحرف **c** (مثل $\\cos, \\cot, \\csc$) تحمل إشارة **سالبة** دائماً!',
    workedExample: {
      problemLatex: 'f(x) = (x^2 + 1)^3',
      steps: [
        { labelAr: 'أنزل الأس واضرب بمشتقة الداخل', mathLatex: "f'(x) = 3(x^2 + 1)^2 \\cdot (2x) = 6x(x^2 + 1)^2" },
      ],
    },
    drills: [
      {
        id: 'dr-1',
        statement: 'ما مشتقة $f(x) = \\cos(2x)$؟',
        options: ['$-2\\sin(2x)$', '$2\\sin(2x)$', '$-\\sin(2x)$', '$2\\cos(2x)$'],
        correctOptionIndex: 0,
        explanationAr: 'مشتقة $\\cos$ هي $-\\sin$ مع الضرب بمشتقة الزاوية ($2$).',
      },
      {
        id: 'dr-2',
        statement: 'ما مشتقة $x^3 - 5x + 7$؟',
        options: ['$3x^2 - 5$', '$3x^2 + 7$', '$x^2 - 5$', '$3x - 5$'],
        correctOptionIndex: 0,
        explanationAr: 'مشتقة الثابت $7$ تساوي صفراً.',
      },
    ],
  },
  integration_basics: {
    skillId: 'integration_basics',
    titleAr: 'أساسيات التكامل (ثابت $C$ وتوفير المشتقة)',
    estimatedMinutes: 3,
    whyNeededAr: 'في الوزاري، نسيان $+ C$ في التكامل غير المحدد يُفقدك درجة مباشرة حتى لو كان الحل صحيحاً!',
    coreRuleMarkdown:
      'أضف **1** للأس واقسم على الأس الجديد بشرط $n \\neq -1$. وعند تكامل قوس مرفوع لأس يجب **توفير مشتقة داخل القوس** أولاً.',
    coreRuleLatex: '\\int x^n\\,dx = \\frac{x^{n+1}}{n+1} + C \\quad (n \\neq -1)',
    memoryTrickAr: 'قبل أن تغادر سؤال تكامل غير محدد اسأل نفسك: **هل كتبت $+ C$؟**',
    workedExample: {
      problemLatex: '\\int 3x^2\\,dx',
      steps: [
        { labelAr: 'أضف 1 للأس واقسم على 3', mathLatex: '3 \\cdot \\frac{x^3}{3} + C = x^3 + C' },
      ],
    },
    drills: [
      {
        id: 'ib-1',
        statement: 'ما ناتج $\\int 2x\\,dx$؟',
        options: ['$x^2 + C$', '$x^2$', '$2x^2 + C$', '$2 + C$'],
        correctOptionIndex: 0,
        explanationAr: 'لا ننسى ثابت التكامل $+ C$ في التكامل غير المحدد.',
      },
      {
        id: 'ib-2',
        statement: 'ما ناتج $\\int \\cos x\\,dx$؟',
        options: ['$\\sin x + C$', '$-\\sin x + C$', '$\\cos x + C$', '$-\\cos x + C$'],
        correctOptionIndex: 0,
        explanationAr: 'لأن مشتقة $\\sin x$ هي $\\cos x$ (بدون سالب).',
      },
    ],
  },
};

export function detectPrerequisiteFromContext(ctx: {
  mistakeCategory?: string;
  mistakeText?: string;
  exerciseStatement?: string;
  lessonTitle?: string;
}): StaticSkillId {
  const cat = String(ctx.mistakeCategory || '').toLowerCase();
  const hay = `${ctx.mistakeText || ''} ${ctx.exerciseStatement || ''} ${ctx.lessonTitle || ''}`.toLowerCase();

  if (cat === 'quadrant_angle_error' || /ربع|إسناد|الربع|سعة|ديموافر|de moivre/.test(hay)) {
    return 'unit_circle_quadrants';
  }
  if (/مرافق|الصيغة العادية|الصيغة الجبرية|a\s*\+\s*bi|قسمة.*مركب/.test(hay)) {
    return 'conjugate_division';
  }
  if (/i\^|قوى i|الوحدة التخيلية|تخيلي/.test(hay)) {
    return 'complex_i_powers';
  }
  if (/دستور|المميز|b\^2\s*-\s*4ac|معادلة تربيعية/.test(hay)) {
    return 'quadratic_formula';
  }
  if (/\\int|تكامل|ثابت التكامل/.test(hay)) {
    return 'integration_basics';
  }
  if (/مشتقة|تفاضل|اشتق|سلسلة|f'|dy\/dx/.test(hay)) {
    return 'derivative_rules';
  }
  if (/\\sin\^2|\\cos\^2|متطابق|ضعف الزاوية|\\tan\^2|\\sec\^2/.test(hay)) {
    return 'trig_identities';
  }
  if (/\\sin|\\cos|\\tan|\\pi\/[346]|زاوية خاصة/.test(hay)) {
    return 'trig_special_angles';
  }
  if (/تجربة|فرق بين مربعين|مربع حدين|تحليل|مكعبين|x\^2\s*[+-]/.test(hay)) {
    return 'factoring_and_identities';
  }
  if (/\\sqrt|جذر|توحيد المقام|كسر/.test(hay)) {
    return 'fractions_and_radicals';
  }
  if (cat === 'sign_error' || /إشارة|سالب|أقواس|أس/.test(hay)) {
    return 'signs_and_powers';
  }
  if (cat === 'formula_error') return 'factoring_and_identities';
  return 'signs_and_powers';
}

// Bounded in-memory cache for AI-generated niche rescue cards
const customRescueCache = new Map<string, PrerequisiteRescueCard>();

export async function getOrGeneratePrerequisiteRescueCard(input: {
  skillId?: PrerequisiteSkillId;
  mistakeCategory?: string;
  mistakeText?: string;
  statement?: string;
  lessonTitle?: string;
}): Promise<PrerequisiteRescueCard> {
  if (input.skillId && input.skillId !== 'custom_ai' && input.skillId in PREREQUISITE_REGISTRY) {
    return { ...PREREQUISITE_REGISTRY[input.skillId as StaticSkillId], cached: true };
  }

  // If custom_ai explicitly requested with rich context, try unified Gemini first
  if (input.skillId === 'custom_ai' && (input.mistakeText || input.statement)) {
    const cacheKey = `${input.lessonTitle || ''}:${(input.mistakeText || input.statement || '').slice(0, 80)}`;
    const cached = customRescueCache.get(cacheKey);
    if (cached) return { ...cached, cached: true };

    try {
      const { response } = await generateContentWithAutoDiscovery(
        () => ({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `أنشئ بطاقة إنقاذ سريعة (3 دقائق) لأساس رياضي مفقود لطالب سادس علمي عراقي.\nالدرس: ${input.lessonTitle || 'عام'}\nالخطأ/السياق: ${input.mistakeText || input.statement}\nأعد JSON فقط يحتوي titleAr, whyNeededAr, coreRuleMarkdown, coreRuleLatex, memoryTrickAr, workedExample, و drills (سؤالين اختيار من متعدد مع options من 4 عناصر وcorrectOptionIndex وexplanationAr).`,
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleAr: { type: Type.STRING },
                whyNeededAr: { type: Type.STRING },
                coreRuleMarkdown: { type: Type.STRING },
                coreRuleLatex: { type: Type.STRING },
                memoryTrickAr: { type: Type.STRING },
                workedExample: {
                  type: Type.OBJECT,
                  properties: {
                    problemLatex: { type: Type.STRING },
                    steps: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          labelAr: { type: Type.STRING },
                          mathLatex: { type: Type.STRING },
                        },
                        required: ['labelAr', 'mathLatex'],
                      },
                    },
                  },
                  required: ['problemLatex', 'steps'],
                },
                drills: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      statement: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correctOptionIndex: { type: Type.INTEGER },
                      explanationAr: { type: Type.STRING },
                    },
                    required: ['statement', 'options', 'correctOptionIndex', 'explanationAr'],
                  },
                },
              },
              required: [
                'titleAr',
                'whyNeededAr',
                'coreRuleMarkdown',
                'coreRuleLatex',
                'memoryTrickAr',
                'workedExample',
                'drills',
              ],
            },
          },
        }),
        { contextLabel: 'PrerequisiteRescueCustom', timeoutMs: 25000 }
      );

      const parsed = JSON.parse(String(response?.text || '{}'));
      if (parsed?.titleAr && Array.isArray(parsed?.drills) && parsed.drills.length >= 1) {
        const card: PrerequisiteRescueCard = {
          skillId: 'custom_ai',
          titleAr: String(parsed.titleAr).trim(),
          estimatedMinutes: 3,
          whyNeededAr: String(parsed.whyNeededAr || '').trim(),
          coreRuleMarkdown: String(parsed.coreRuleMarkdown || '').trim(),
          coreRuleLatex: String(parsed.coreRuleLatex || '').trim(),
          memoryTrickAr: String(parsed.memoryTrickAr || '').trim(),
          workedExample: {
            problemLatex: String(parsed.workedExample?.problemLatex || ''),
            steps: Array.isArray(parsed.workedExample?.steps) ? parsed.workedExample.steps : [],
          },
          drills: parsed.drills.slice(0, 2).map((d: any, i: number) => ({
            id: `ai-drill-${i + 1}`,
            statement: String(d.statement || ''),
            options: Array.isArray(d.options) ? d.options.slice(0, 4).map(String) : [],
            correctOptionIndex: Math.max(0, Math.min(3, Number(d.correctOptionIndex) || 0)),
            explanationAr: String(d.explanationAr || ''),
          })),
          cached: false,
        };
        customRescueCache.set(cacheKey, card);
        if (customRescueCache.size > 150) {
          const oldest = customRescueCache.keys().next().value;
          if (oldest) customRescueCache.delete(oldest);
        }
        return card;
      }
    } catch {
      // Gracefully fall through to deterministic registry match
    }
  }

  const detected = detectPrerequisiteFromContext({
    mistakeCategory: input.mistakeCategory,
    mistakeText: input.mistakeText,
    exerciseStatement: input.statement,
    lessonTitle: input.lessonTitle,
  });
  return { ...PREREQUISITE_REGISTRY[detected], cached: true };
}
