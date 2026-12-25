/**
 * Miyar Cortex (نواة مِعيار العصبية) — Phase 1
 * Iraqi 6th Preparatory Scientific Mathematics Prerequisite Knowledge Graph
 * and structured Error DNA Taxonomy.
 *
 * Pure TypeScript module (zero runtime dependencies) safe for both browser & Node/Vercel runtimes.
 */

export type ErrorDnaType =
  | 'sign_flip'
  | 'quadrant_angle_confusion'
  | 'premature_substitution'
  | 'domain_interval_split_missed'
  | 'algebraic_manipulation'
  | 'conceptual_misunderstanding'
  | 'formula_recall_gap'
  | 'time_pressure_rush';

export interface ErrorDnaMeta {
  id: ErrorDnaType;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  severityWeight: number; // 1.0 - 2.0 cognitive impact multiplier
  remediationHintAr: string;
  remediationHintEn: string;
}

export const ERROR_DNA_VALUES: readonly ErrorDnaType[] = [
  'sign_flip',
  'quadrant_angle_confusion',
  'premature_substitution',
  'domain_interval_split_missed',
  'algebraic_manipulation',
  'conceptual_misunderstanding',
  'formula_recall_gap',
  'time_pressure_rush',
] as const;

export const ERROR_DNA_TAXONOMY: Record<ErrorDnaType, ErrorDnaMeta> = {
  sign_flip: {
    id: 'sign_flip',
    labelAr: 'خطأ إشارة',
    labelEn: 'Sign Flip',
    descriptionAr: 'قلب إشارة سالبة/موجبة أثناء النقل أو التوزيع أو المشتقة أو حدود التكامل.',
    descriptionEn: 'Reversed positive/negative sign during transposition, distribution, differentiation, or integration bounds.',
    severityWeight: 1.15,
    remediationHintAr: 'راجع خطوات التوزيع وتبديل الإشارات بالكتابة البطيئة عند كل قوس سالب.',
    remediationHintEn: 'Slow down when distributing minus signs and verify sign changes across each bracket.',
  },
  quadrant_angle_confusion: {
    id: 'quadrant_angle_confusion',
    labelAr: 'خلط الربع وسعة الزاوية',
    labelEn: 'Quadrant & Argument Confusion',
    descriptionAr: 'خطأ في تحديد الربع في مستوى آرجاند أو حساب السعة الأساسية للعدد المركب أو إشارة الدوال المثلثية.',
    descriptionEn: 'Misidentifying the Argand quadrant, principal argument, or trigonometric function sign.',
    severityWeight: 1.45,
    remediationHintAr: 'ارسم مستوى الإحداثيات وحدّد إشارتي (x, y) قبل كتابة زاوية الإسناد والربع.',
    remediationHintEn: 'Sketch the coordinate plane and confirm the signs of (x, y) before finding the principal angle.',
  },
  premature_substitution: {
    id: 'premature_substitution',
    labelAr: 'تعويض متغير قبل الاشتقاق',
    labelEn: 'Premature Variable Substitution',
    descriptionAr: 'تعويض قيمة المتغير المعطاة لحظياً قبل اشتقاق العلاقة في مسائل المعدلات المرتبطة بالزمن.',
    descriptionEn: 'Substituting instantaneous numerical values before differentiating the governing relation in related rates.',
    severityWeight: 1.6,
    remediationHintAr: 'تذكّر قاعدة المعدلات: الثابت الدائم يُعوّض قبل الاشتقاق، أما المتغير اللحظي فيُعوّض بعد الاشتقاق فقط.',
    remediationHintEn: 'Only permanent constants are substituted before differentiating; substitute changing values after.',
  },
  domain_interval_split_missed: {
    id: 'domain_interval_split_missed',
    labelAr: 'نسيان تجزئة فترة التكامل',
    labelEn: 'Missed Integration Interval Split',
    descriptionAr: 'عدم تجزئة التكامل المحدد عند جذور الدالة داخل الفترة في القيمة المطلقة والدوال الشطرية والمساحات.',
    descriptionEn: 'Failing to split a definite integral at interior zeros for absolute-value, piecewise, or area problems.',
    severityWeight: 1.65,
    remediationHintAr: 'صفّر الدالة أولاً وتحقّق هل تقع الجذور داخل الفترة المفتوحة (a, b) قبل البدء بالتكامل.',
    remediationHintEn: 'Solve f(x) = 0 first and check whether any roots lie inside (a, b) before integrating.',
  },
  algebraic_manipulation: {
    id: 'algebraic_manipulation',
    labelAr: 'خطأ تبسيط جبري',
    labelEn: 'Algebraic Manipulation Error',
    descriptionAr: 'خطأ في التحليل، توحيد المقامات، ضرب المرافق، فك الأقواس، أو التربيع والجذور.',
    descriptionEn: 'Slip during factoring, common denominators, multiplying conjugates, expanding brackets, or radicals.',
    severityWeight: 1.25,
    remediationHintAr: 'تحقّق من كل خطوة جبرية بتعويض عدد بسيط ومقارنة الطرفين قبل المتابعة.',
    remediationHintEn: 'Spot-check algebraic rewrites by substituting a simple test number before advancing.',
  },
  conceptual_misunderstanding: {
    id: 'conceptual_misunderstanding',
    labelAr: 'فجوة مفهومية في المبرهنة',
    labelEn: 'Conceptual / Theorem Gap',
    descriptionAr: 'عدم التحقق من شروط المبرهنة أو خلط بين خواص القطوع أو حالات الاشتقاق والتكامل.',
    descriptionEn: 'Skipping theorem preconditions or confusing conic properties, differentiability, or geometry theorems.',
    severityWeight: 1.85,
    remediationHintAr: 'عُد إلى شروط المبرهنة الأساسية وتدرّب على مثال تمهيدي قبل إعادة السؤال الوزاري.',
    remediationHintEn: 'Revisit the core theorem conditions and work a foundational example before retrying.',
  },
  formula_recall_gap: {
    id: 'formula_recall_gap',
    labelAr: 'نسيان قانون أساسي',
    labelEn: 'Formula Recall Gap',
    descriptionAr: 'نسيان أو كتابة غير دقيقة لقانون قياسي (ديموافر، المعادلة القياسية للقطع، المشتقة أو التكامل المثلثي).',
    descriptionEn: 'Missing or misrecalling a core formula (De Moivre, conic equation, derivative, or trig integral).',
    severityWeight: 1.5,
    remediationHintAr: 'ثبّت القانون في بطاقات المراجعة السريعة واكتبه بيدك قبل التعويض في كل حل.',
    remediationHintEn: 'Reinforce this formula with quick-recall cards and write it explicitly before substituting.',
  },
  time_pressure_rush: {
    id: 'time_pressure_rush',
    labelAr: 'تسرّع تحت ضغط الوقت',
    labelEn: 'Time-Pressure Rush',
    descriptionAr: 'إجابة خاطئة سريعة للغاية توحي بقفزة ذهنية أو عدم قراءة كامل المطلوب في السؤال.',
    descriptionEn: 'Very fast incorrect attempt suggesting a skipped step or incomplete reading of the prompt.',
    severityWeight: 1.1,
    remediationHintAr: 'امنح نفسك 5 ثوانٍ لتحديد المطلوب النهائي والمعطيات قبل اختيار الإجابة.',
    remediationHintEn: 'Take 5 seconds to confirm what is being asked before committing to an answer.',
  },
};

export interface CortexSkillNode {
  id: string;
  chapterNumber: 1 | 2 | 3 | 4 | 5 | 6;
  chapterTitleAr: string;
  chapterTitleEn: string;
  titleAr: string;
  titleEn: string;
  prerequisites: string[];
  keywords: string[];
  ministerialWeight: 1 | 2 | 3 | 4 | 5;
  commonErrorDnas: ErrorDnaType[];
}

export const IRAQI_MATH_KNOWLEDGE_GRAPH: readonly CortexSkillNode[] = [
  // ═══ CHAPTER 1: COMPLEX NUMBERS (الأعداد المركبة) ═══
  {
    id: 'ch1_imaginary_ops',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'قوى i والعمليات الجبرية بالصيغة العادية',
    titleEn: 'Powers of i & Standard Form Operations',
    prerequisites: [],
    keywords: ['عدد مركب', 'الصيغة العادية', 'قوى i', 'تخيلي', 'complex', 'imaginary', 'standard form'],
    ministerialWeight: 3,
    commonErrorDnas: ['sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch1_conjugate_division',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'المرافق وقسمة الأعداد المركبة وإيجاد x, y',
    titleEn: 'Complex Conjugate, Division & Finding x, y',
    prerequisites: ['ch1_imaginary_ops'],
    keywords: ['المرافق', 'مرافق', 'قسمة', 'حقيقي', 'قيمة x', 'x و y', 'conjugate', 'real and imaginary'],
    ministerialWeight: 5,
    commonErrorDnas: ['sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch1_quadratic_roots',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'الجذر التربيعي وحل المعادلة التربيعية في C',
    titleEn: 'Square Roots & Quadratic Equations in C',
    prerequisites: ['ch1_conjugate_division'],
    keywords: ['الجذر التربيعي', 'المعادلة التربيعية', 'الدستور', 'تكوين المعادلة', 'square root', 'quadratic'],
    ministerialWeight: 4,
    commonErrorDnas: ['algebraic_manipulation', 'formula_recall_gap', 'sign_flip'],
  },
  {
    id: 'ch1_omega',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'الجذور التكعيبية للواحد الصحيح (الأوميكا)',
    titleEn: 'Cube Roots of Unity (Omega)',
    prerequisites: ['ch1_quadratic_roots'],
    keywords: ['أوميكا', 'اوميكا', 'الجذور التكعيبية للواحد', 'omega', 'cube roots of unity'],
    ministerialWeight: 4,
    commonErrorDnas: ['formula_recall_gap', 'sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch1_argand_modulus',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'مستوى آرجاند والمقياس والسعة الأساسية',
    titleEn: 'Argand Plane, Modulus & Principal Argument',
    prerequisites: ['ch1_imaginary_ops'],
    keywords: ['آرجاند', 'ارجاند', 'المقياس', 'السعة', 'الشكل الهندسي', 'argand', 'modulus', 'argument'],
    ministerialWeight: 4,
    commonErrorDnas: ['quadrant_angle_confusion', 'sign_flip', 'formula_recall_gap'],
  },
  {
    id: 'ch1_polar_form',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'الصيغة القطبية للعدد المركب',
    titleEn: 'Polar Form of Complex Numbers',
    prerequisites: ['ch1_argand_modulus'],
    keywords: ['الصيغة القطبية', 'قطبية', 'cos', 'sin', 'polar form'],
    ministerialWeight: 4,
    commonErrorDnas: ['quadrant_angle_confusion', 'formula_recall_gap'],
  },
  {
    id: 'ch1_demoivre',
    chapterNumber: 1,
    chapterTitleAr: 'الأعداد المركبة',
    chapterTitleEn: 'Complex Numbers',
    titleAr: 'مبرهنة ديموافر ونتيجتها (الجذور النونية)',
    titleEn: "De Moivre's Theorem & nth Roots",
    prerequisites: ['ch1_polar_form'],
    keywords: ['ديموافر', 'نتيجة ديموافر', 'الجذور النونية', 'de moivre', 'demoivre', 'nth root'],
    ministerialWeight: 5,
    commonErrorDnas: ['quadrant_angle_confusion', 'formula_recall_gap', 'sign_flip'],
  },

  // ═══ CHAPTER 2: CONIC SECTIONS (القطوع المخروطية) ═══
  {
    id: 'ch2_parabola_standard',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'القطع المكافئ: المعادلة القياسية والبؤرة والدليل',
    titleEn: 'Parabola: Standard Equation, Focus & Directrix',
    prerequisites: [],
    keywords: ['قطع مكافئ', 'المكافئ', 'الدليل', 'البؤرة', 'parabola', 'directrix', 'focus'],
    ministerialWeight: 4,
    commonErrorDnas: ['sign_flip', 'formula_recall_gap'],
  },
  {
    id: 'ch2_parabola_definition',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'القطع المكافئ باستخدام التعريف وانسحاب المحاور',
    titleEn: 'Parabola by Definition & Axis Translation',
    prerequisites: ['ch2_parabola_standard'],
    keywords: ['تعريف القطع المكافئ', 'انسحاب المكافئ', 'parabola definition', 'translation'],
    ministerialWeight: 3,
    commonErrorDnas: ['algebraic_manipulation', 'conceptual_misunderstanding'],
  },
  {
    id: 'ch2_ellipse_standard',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'القطع الناقص: المحوران والاختلاف المركزي والعلاقة الذهبية',
    titleEn: 'Ellipse: Axes, Eccentricity & Key Relation',
    prerequisites: ['ch2_parabola_standard'],
    keywords: ['قطع ناقص', 'الناقص', 'المحور الكبير', 'المحور الصغير', 'الاختلاف المركزي', 'ellipse', 'eccentricity'],
    ministerialWeight: 5,
    commonErrorDnas: ['formula_recall_gap', 'conceptual_misunderstanding', 'algebraic_manipulation'],
  },
  {
    id: 'ch2_hyperbola_standard',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'القطع الزائد: المعادلة القياسية والرأسان والمحاور',
    titleEn: 'Hyperbola: Standard Equation, Vertices & Axes',
    prerequisites: ['ch2_ellipse_standard'],
    keywords: ['قطع زائد', 'الزائد', 'المحور الحقيقي', 'المحور التخيلي', 'المرافق للقطع', 'hyperbola'],
    ministerialWeight: 5,
    commonErrorDnas: ['sign_flip', 'formula_recall_gap', 'conceptual_misunderstanding'],
  },
  {
    id: 'ch2_conic_combined',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'المسائل الوزارية المشتركة بين القطوع الثلاثة',
    titleEn: 'Combined Conic Sections & Shared Foci Problems',
    prerequisites: ['ch2_parabola_standard', 'ch2_ellipse_standard', 'ch2_hyperbola_standard'],
    keywords: ['بؤرتاه', 'يمر ببؤرة', 'القطوع', 'ثابت k', 'h و k', 'conic', 'combined conics', 'shared focus'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'algebraic_manipulation', 'sign_flip'],
  },
  {
    id: 'ch2_conic_definition_locus',
    chapterNumber: 2,
    chapterTitleAr: 'القطوع المخروطية',
    chapterTitleEn: 'Conic Sections',
    titleAr: 'القطع الناقص والزائد باستخدام التعريف',
    titleEn: 'Ellipse & Hyperbola Using Geometric Definition',
    prerequisites: ['ch2_ellipse_standard', 'ch2_hyperbola_standard'],
    keywords: ['تعريف القطع الناقص', 'تعريف القطع الزائد', 'مجموع بعدي', 'الفرق المطلق', 'locus'],
    ministerialWeight: 3,
    commonErrorDnas: ['algebraic_manipulation', 'sign_flip'],
  },

  // ═══ CHAPTER 3: DIFFERENTIATION (التفاضل وتطبيقاته) ═══
  {
    id: 'ch3_higher_implicit_deriv',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'المشتقات ذات الرتب العليا والاشتقاق الضمني',
    titleEn: 'Higher-Order & Implicit Differentiation',
    prerequisites: [],
    keywords: ['مشتقة عليا', 'المشتقة الثانية', 'اشتقاق ضمني', 'ضمني', 'برهن أن', 'implicit', 'higher derivative'],
    ministerialWeight: 4,
    commonErrorDnas: ['algebraic_manipulation', 'sign_flip', 'formula_recall_gap'],
  },
  {
    id: 'ch3_related_rates',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'المعدلات المرتبطة بالزمن',
    titleEn: 'Related Rates of Change',
    prerequisites: ['ch3_higher_implicit_deriv'],
    keywords: ['المعدلات الزمنية', 'معدل التغير', 'مرتبطة بالزمن', 'سلم', 'مخروط', 'ظل', 'related rates', 'dy/dt', 'dx/dt'],
    ministerialWeight: 5,
    commonErrorDnas: ['premature_substitution', 'sign_flip', 'formula_recall_gap'],
  },
  {
    id: 'ch3_rolle_theorem',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'مبرهنة رول وشروط الاستمرارية والاشتقاق',
    titleEn: "Rolle's Theorem & Conditions",
    prerequisites: ['ch3_higher_implicit_deriv'],
    keywords: ['مبرهنة رول', 'رول', 'قيمة c', 'استمرارية', 'rolle', 'continuous'],
    ministerialWeight: 4,
    commonErrorDnas: ['conceptual_misunderstanding', 'algebraic_manipulation'],
  },
  {
    id: 'ch3_mvt',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'مبرهنة القيمة المتوسطة',
    titleEn: 'Mean Value Theorem (MVT)',
    prerequisites: ['ch3_rolle_theorem'],
    keywords: ['القيمة المتوسطة', 'ميل الوتر', 'ميل المماس', 'mean value', 'mvt'],
    ministerialWeight: 4,
    commonErrorDnas: ['conceptual_misunderstanding', 'sign_flip', 'formula_recall_gap'],
  },
  {
    id: 'ch3_linear_approximation',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'التقريب باستخدام نتيجة مبرهنة القيمة المتوسطة',
    titleEn: 'Linear Approximation Using Differentials',
    prerequisites: ['ch3_mvt'],
    keywords: ['التقريب', 'بصورة تقريبية', 'مقدار التغير التقريبي', 'approximation', 'linear approximation'],
    ministerialWeight: 5,
    commonErrorDnas: ['sign_flip', 'algebraic_manipulation', 'formula_recall_gap'],
  },
  {
    id: 'ch3_extrema_monotonicity',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'النهايات العظمى والصغرى ومناطق التزايد والتناقص',
    titleEn: 'Local Extrema & Monotonicity Intervals',
    prerequisites: ['ch3_higher_implicit_deriv'],
    keywords: ['نهاية عظمى', 'نهاية صغرى', 'نقطة حرجة', 'التزايد والتناقص', 'مشتقة أولى', 'extrema', 'critical point'],
    ministerialWeight: 5,
    commonErrorDnas: ['sign_flip', 'conceptual_misunderstanding'],
  },
  {
    id: 'ch3_concavity_inflection',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'التقعّر والتحدّب ونقاط الانقلاب وإيجاد الثوابت',
    titleEn: 'Concavity, Inflection Points & Finding Constants',
    prerequisites: ['ch3_extrema_monotonicity'],
    keywords: ['تقعر', 'تحدب', 'انقلاب', 'الثوابت a و b', 'concavity', 'inflection', 'constants'],
    ministerialWeight: 5,
    commonErrorDnas: ['sign_flip', 'algebraic_manipulation', 'conceptual_misunderstanding'],
  },
  {
    id: 'ch3_curve_sketching',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'رسم الدوال (كثيرات الحدود والنسبية والمحاذيات)',
    titleEn: 'Curve Sketching & Asymptotes',
    prerequisites: ['ch3_concavity_inflection'],
    keywords: ['رسم الدالة', 'ارسم', 'محاذي', 'المحاذي العمودي', 'الأفقي', 'التناظر', 'curve sketching', 'asymptote'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch3_optimization',
    chapterNumber: 3,
    chapterTitleAr: 'التفاضل',
    chapterTitleEn: 'Differentiation',
    titleAr: 'تطبيقات النهايات العظمى والصغرى (المسائل التطبيقية)',
    titleEn: 'Applied Optimization Problems',
    prerequisites: ['ch3_extrema_monotonicity', 'ch2_parabola_standard'],
    keywords: ['أكبر ما يمكن', 'أصغر ما يمكن', 'أقل ما يمكن', 'تطبيقات على النهايات', 'optimization', 'maximum area', 'minimum'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'algebraic_manipulation', 'formula_recall_gap'],
  },

  // ═══ CHAPTER 4: INTEGRATION (التكامل) ═══
  {
    id: 'ch4_basic_antiderivatives',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'التكامل غير المحدد وقواعد القوى والدالة المرفوعة لأس',
    titleEn: 'Indefinite Integrals & Chain Power Rule',
    prerequisites: ['ch3_higher_implicit_deriv'],
    keywords: ['تكامل غير محدد', 'مشتقة داخل القوس', 'ثابت التكامل', 'antiderivative', 'indefinite integral'],
    ministerialWeight: 4,
    commonErrorDnas: ['formula_recall_gap', 'algebraic_manipulation', 'sign_flip'],
  },
  {
    id: 'ch4_trig_integrals',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'تكاملات الدوال المثلثية والمتطابقات',
    titleEn: 'Trigonometric Integrals & Identities',
    prerequisites: ['ch4_basic_antiderivatives'],
    keywords: ['تكامل مثلثي', 'sec', 'tan', 'csc', 'cot', 'sin^2', 'cos^2', 'trigonometric integral'],
    ministerialWeight: 5,
    commonErrorDnas: ['formula_recall_gap', 'sign_flip', 'quadrant_angle_confusion'],
  },
  {
    id: 'ch4_ln_exp_integrals',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'تكامل اللوغاريتم الطبيعي والدالة الأسية',
    titleEn: 'Natural Log (ln) & Exponential Integrals',
    prerequisites: ['ch4_basic_antiderivatives'],
    keywords: ['اللوغاريتم الطبيعي', 'ln', 'e^x', 'الدالة الأسية', 'natural log', 'exponential'],
    ministerialWeight: 5,
    commonErrorDnas: ['formula_recall_gap', 'sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch4_definite_properties',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'التكامل المحدد وخواصه',
    titleEn: 'Definite Integral & Fundamental Properties',
    prerequisites: ['ch4_basic_antiderivatives', 'ch4_trig_integrals', 'ch4_ln_exp_integrals'],
    keywords: ['التكامل المحدد', 'حدود التكامل', 'مبرهنة التكامل', 'definite integral', 'fundamental theorem'],
    ministerialWeight: 4,
    commonErrorDnas: ['sign_flip', 'algebraic_manipulation'],
  },
  {
    id: 'ch4_piecewise_abs_split',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'تكامل القيمة المطلقة والدوال الشطرية (تجزئة الفترة)',
    titleEn: 'Absolute Value & Piecewise Integral Splitting',
    prerequisites: ['ch4_definite_properties'],
    keywords: ['القيمة المطلقة', 'دالة شطرية', 'تجزئة الفترة', 'absolute value', 'piecewise', 'split interval'],
    ministerialWeight: 5,
    commonErrorDnas: ['domain_interval_split_missed', 'sign_flip', 'conceptual_misunderstanding'],
  },
  {
    id: 'ch4_area_between_curves',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'المساحة المحددة بمنحني الدالة أو منحنيين',
    titleEn: 'Area Under & Between Curves',
    prerequisites: ['ch4_piecewise_abs_split', 'ch4_trig_integrals'],
    keywords: ['المساحة', 'محور السينات', 'منحنيين', 'area between curves', 'area under curve'],
    ministerialWeight: 5,
    commonErrorDnas: ['domain_interval_split_missed', 'sign_flip', 'quadrant_angle_confusion'],
  },
  {
    id: 'ch4_motion_and_volume',
    chapterNumber: 4,
    chapterTitleAr: 'التكامل',
    chapterTitleEn: 'Integration',
    titleAr: 'المسافة والإزاحة والحجوم الدورانية',
    titleEn: 'Distance, Displacement & Volumes of Revolution',
    prerequisites: ['ch4_piecewise_abs_split'],
    keywords: ['المسافة', 'الإزاحة', 'السرعة', 'التعجيل', 'الحجم الدوراني', 'volume of revolution', 'displacement', 'distance'],
    ministerialWeight: 5,
    commonErrorDnas: ['domain_interval_split_missed', 'formula_recall_gap', 'conceptual_misunderstanding'],
  },

  // ═══ CHAPTER 5: DIFFERENTIAL EQUATIONS (المعادلات التفاضلية) ═══
  {
    id: 'ch5_order_degree_verify',
    chapterNumber: 5,
    chapterTitleAr: 'المعادلات التفاضلية',
    chapterTitleEn: 'Differential Equations',
    titleAr: 'الرتبة والدرجة وإثبات أن العلاقة حل للمعادلة التفاضلية',
    titleEn: 'Order, Degree & Verifying ODE Solutions',
    prerequisites: ['ch3_higher_implicit_deriv'],
    keywords: ['رتبة', 'درجة', 'معادلة تفاضلية', 'هل العلاقة حل', 'أثبت أن العلاقة حل', 'order and degree', 'verify solution'],
    ministerialWeight: 4,
    commonErrorDnas: ['conceptual_misunderstanding', 'algebraic_manipulation', 'sign_flip'],
  },
  {
    id: 'ch5_separable_ode',
    chapterNumber: 5,
    chapterTitleAr: 'المعادلات التفاضلية',
    chapterTitleEn: 'Differential Equations',
    titleAr: 'المعادلات التفاضلية القابلة لفصل المتغيرات',
    titleEn: 'Separable Differential Equations',
    prerequisites: ['ch5_order_degree_verify', 'ch4_ln_exp_integrals', 'ch4_trig_integrals'],
    keywords: ['فصل المتغيرات', 'حل المعادلة التفاضلية', 'separable', 'differential equation'],
    ministerialWeight: 5,
    commonErrorDnas: ['algebraic_manipulation', 'formula_recall_gap', 'sign_flip'],
  },
  {
    id: 'ch5_homogeneous_ode',
    chapterNumber: 5,
    chapterTitleAr: 'المعادلات التفاضلية',
    chapterTitleEn: 'Differential Equations',
    titleAr: 'المعادلات التفاضلية المتجانسة',
    titleEn: 'Homogeneous Differential Equations',
    prerequisites: ['ch5_separable_ode'],
    keywords: ['متجانسة', 'المعادلة المتجانسة', 'y = vx', 'homogeneous'],
    ministerialWeight: 4,
    commonErrorDnas: ['algebraic_manipulation', 'conceptual_misunderstanding', 'formula_recall_gap'],
  },
  {
    id: 'ch5_applied_ode',
    chapterNumber: 5,
    chapterTitleAr: 'المعادلات التفاضلية',
    chapterTitleEn: 'Differential Equations',
    titleAr: 'تطبيقات المعادلات التفاضلية والنمو والتلاشي',
    titleEn: 'Applied ODEs (Growth, Decay & Initial Conditions)',
    prerequisites: ['ch5_separable_ode'],
    keywords: ['شرط ابتدائي', 'النمو', 'التلاشي', 'initial condition', 'growth', 'decay'],
    ministerialWeight: 3,
    commonErrorDnas: ['premature_substitution', 'formula_recall_gap'],
  },

  // ═══ CHAPTER 6: 3D SOLID GEOMETRY (الهندسة الفضائية) ═══
  {
    id: 'ch6_dihedral_angles',
    chapterNumber: 6,
    chapterTitleAr: 'الهندسة الفضائية',
    chapterTitleEn: 'Solid Geometry',
    titleAr: 'الزاوية الزوجية والعائدة وتعريف تعامد مستويين',
    titleEn: 'Dihedral Angle & Perpendicular Planes',
    prerequisites: [],
    keywords: ['زاوية زوجية', 'زاوية عائدة', 'تعامد مستويين', 'هندسة فضائية', 'dihedral angle', 'solid geometry'],
    ministerialWeight: 3,
    commonErrorDnas: ['conceptual_misunderstanding'],
  },
  {
    id: 'ch6_theorem_7',
    chapterNumber: 6,
    chapterTitleAr: 'الهندسة الفضائية',
    chapterTitleEn: 'Solid Geometry',
    titleAr: 'مبرهنة 7 ونتيجتها (تعامد المستويات)',
    titleEn: 'Theorem 7 & Its Converse',
    prerequisites: ['ch6_dihedral_angles'],
    keywords: ['مبرهنة 7', 'مبرهنة ٧', 'theorem 7', 'معطيات', 'المطلوب إثباته'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'formula_recall_gap'],
  },
  {
    id: 'ch6_theorem_8',
    chapterNumber: 6,
    chapterTitleAr: 'الهندسة الفضائية',
    chapterTitleEn: 'Solid Geometry',
    titleAr: 'مبرهنة 8 (المستوي العمودي على مستويين متقاطعين)',
    titleEn: 'Theorem 8 (Plane Perpendicular to Two Planes)',
    prerequisites: ['ch6_theorem_7'],
    keywords: ['مبرهنة 8', 'مبرهنة ٨', 'theorem 8', 'مستويين متقاطعين'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'formula_recall_gap'],
  },
  {
    id: 'ch6_theorem_9_projection',
    chapterNumber: 6,
    chapterTitleAr: 'الهندسة الفضائية',
    chapterTitleEn: 'Solid Geometry',
    titleAr: 'مبرهنة 9 والإسقاط العمودي وزاوية الميل',
    titleEn: 'Theorem 9, Orthogonal Projection & Inclination',
    prerequisites: ['ch6_theorem_8'],
    keywords: ['مبرهنة 9', 'مبرهنة ٩', 'theorem 9', 'الإسقاط العمودي', 'مسقط', 'زاوية الميل', 'projection'],
    ministerialWeight: 5,
    commonErrorDnas: ['conceptual_misunderstanding', 'quadrant_angle_confusion'],
  },
] as const;

const SKILL_MAP = new Map<string, CortexSkillNode>(
  IRAQI_MATH_KNOWLEDGE_GRAPH.map((node) => [node.id, node])
);

/**
 * Lookup a single skill node by ID.
 */
export function getSkillNode(skillId: string): CortexSkillNode | undefined {
  return SKILL_MAP.get(skillId);
}

/**
 * Traverse upstream prerequisites in a cycle-safe breadth-first order.
 * Returns foundational prerequisites needed BEFORE attempting `skillId`.
 */
export function getUpstreamPrerequisites(
  skillId: string,
  options?: { maxDepth?: number }
): CortexSkillNode[] {
  const start = SKILL_MAP.get(skillId);
  if (!start) return [];

  const maxDepth = options?.maxDepth ?? 12;
  const visited = new Set<string>([skillId]);
  const queue: Array<{ id: string; depth: number }> = start.prerequisites.map((id) => ({
    id,
    depth: 1,
  }));
  const ordered: CortexSkillNode[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth > maxDepth || visited.has(current.id)) continue;
    const node = SKILL_MAP.get(current.id);
    if (!node) continue;

    visited.add(current.id);
    ordered.push(node);

    for (const nextId of node.prerequisites) {
      if (!visited.has(nextId)) {
        queue.push({ id: nextId, depth: current.depth + 1 });
      }
    }
  }

  return ordered;
}

/**
 * Find all downstream skills that directly or indirectly depend on `skillId`.
 */
export function getDownstreamDependents(skillId: string): CortexSkillNode[] {
  if (!SKILL_MAP.has(skillId)) return [];
  const visited = new Set<string>([skillId]);
  const result: CortexSkillNode[] = [];
  const queue: string[] = [skillId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const node of IRAQI_MATH_KNOWLEDGE_GRAPH) {
      if (!visited.has(node.id) && node.prerequisites.includes(cur)) {
        visited.add(node.id);
        result.push(node);
        queue.push(node.id);
      }
    }
  }
  return result;
}

function extractChapterNumber(input: {
  chapterId?: string;
  chapterTitle?: string;
  topic?: string;
  text?: string;
}): number | null {
  const combined = `${input.chapterId || ''} ${input.chapterTitle || ''} ${input.topic || ''}`.toLowerCase();
  if (/الأول|الاول|ch[_-]?1|chapter[_-\s]?1|المركبة|complex/.test(combined)) return 1;
  if (/الثاني|ch[_-]?2|chapter[_-\s]?2|القطوع|مخروطية|conic/.test(combined)) return 2;
  if (/الثالث|ch[_-]?3|chapter[_-\s]?3|التفاضل|differentiat/.test(combined)) return 3;
  if (/الرابع|ch[_-]?4|chapter[_-\s]?4|التكامل|integrat/.test(combined)) return 4;
  if (/الخامس|ch[_-]?5|chapter[_-\s]?5|التفاضلية|differential equation/.test(combined)) return 5;
  if (/السادس|ch[_-]?6|chapter[_-\s]?6|الفضائية|هندسة|solid geometry/.test(combined)) return 6;
  return null;
}

/**
 * Map a lesson, chapter, question, or search snippet to ranked skill nodes.
 */
export function mapToSkillNodes(input: {
  chapterId?: string;
  chapterTitle?: string;
  topic?: string;
  lessonTitle?: string;
  tags?: string[];
  text?: string;
}): CortexSkillNode[] {
  const haystack = [
    input.lessonTitle || '',
    input.topic || '',
    input.chapterTitle || '',
    ...(input.tags || []),
    input.text || '',
  ]
    .join(' ')
    .toLowerCase();

  const chapterNum = extractChapterNumber(input);

  const scored: Array<{ node: CortexSkillNode; score: number }> = [];

  for (const node of IRAQI_MATH_KNOWLEDGE_GRAPH) {
    let score = 0;

    if (chapterNum !== null && node.chapterNumber === chapterNum) {
      score += 2;
    }

    for (const kw of node.keywords) {
      const kwLower = kw.toLowerCase();
      if (haystack.includes(kwLower)) {
        score += kwLower.length >= 6 ? 5 : 3;
      }
    }

    if (score > 0) {
      scored.push({ node, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || b.node.ministerialWeight - a.node.ministerialWeight)
    .map((entry) => entry.node);
}

/**
 * Convenience helper returning the highest-ranked matching skillId.
 */
export function inferPrimarySkillId(input: {
  chapterId?: string;
  chapterTitle?: string;
  topic?: string;
  lessonTitle?: string;
  tags?: string[];
  text?: string;
}): string | undefined {
  return mapToSkillNodes(input)[0]?.id;
}

/**
 * Maps existing mistake categories (from `mistakeService`) + optional timing signals
 * into the structured Cortex Error DNA taxonomy.
 */
export function mapMistakeCategoryToErrorDna(
  category?: string,
  timing?: { hesitationMs?: number; totalTimeMs?: number; skillId?: string }
): ErrorDnaType {
  // Detect extreme rush only when answer was submitted very quickly (< 4s total)
  if (timing?.totalTimeMs && timing.totalTimeMs > 0 && timing.totalTimeMs < 4000) {
    return 'time_pressure_rush';
  }

  const normalized = String(category || '').trim().toLowerCase();
  if (normalized === 'sign' || normalized.includes('إشارة') || normalized.includes('اشارة')) {
    return 'sign_flip';
  }
  if (normalized === 'formula' || normalized.includes('قانون')) {
    return 'formula_recall_gap';
  }
  if (normalized === 'algebra' || normalized === 'calculation' || normalized.includes('جبر') || normalized.includes('حساب')) {
    return 'algebraic_manipulation';
  }
  if (normalized === 'misreading' || normalized.includes('قراءة')) {
    return 'time_pressure_rush';
  }

  // Skill-specific contextual DNA refinement when category is generic/method selection
  if (timing?.skillId === 'ch1_demoivre' || timing?.skillId === 'ch1_polar_form' || timing?.skillId === 'ch1_argand_modulus') {
    return 'quadrant_angle_confusion';
  }
  if (timing?.skillId === 'ch3_related_rates') {
    return 'premature_substitution';
  }
  if (
    timing?.skillId === 'ch4_piecewise_abs_split' ||
    timing?.skillId === 'ch4_area_between_curves' ||
    timing?.skillId === 'ch4_motion_and_volume'
  ) {
    return 'domain_interval_split_missed';
  }

  return 'conceptual_misunderstanding';
}

/**
 * Classifies a student's AI Tutor prompt into a PII-free normalized topic cluster slug
 * so we never transmit raw free-text chat content in telemetry payloads.
 */
export function classifyAiTopicCluster(queryText: string, lessonTitle?: string, chapterTitle?: string): string {
  const topSkill = inferPrimarySkillId({
    lessonTitle,
    chapterTitle,
    text: queryText,
  });
  if (topSkill) return topSkill;

  const lower = String(queryText || '').toLowerCase();
  if (/وزاري|ministerial|فخ|trap/.test(lower)) return 'general_ministerial_strategy';
  if (/تجربة|experiment|lab/.test(lower)) return 'general_experiment_walkthrough';
  if (/امتحان|exam|مراجعة|review/.test(lower)) return 'general_exam_prep';
  if (/قانون|formula|ملخص|summary/.test(lower)) return 'general_formula_review';
  return 'general_math_help';
}
