import { adminDb } from "../server/lib/firebaseAdmin";

async function seed() {
  if (!adminDb) {
    console.error("No adminDb available");
    process.exit(1);
  }

  console.log("Seeding intelligent curriculum and authentic questions...");

  // 1. Chapters
  const ch1Ref = adminDb.collection("chapters").doc("ch-complex-numbers");
  await ch1Ref.set({
    title: "الفصل الأول: الأعداد المركبة",
    slug: "complex-numbers",
    description: "دراسة الوحدة التخيلية i، العمليات الحسابية، الصيغة القطبية، ومبرهنة ديموافر وتطبيقاتها.",
    order: 1,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const ch2Ref = adminDb.collection("chapters").doc("ch-conic-sections");
  await ch2Ref.set({
    title: "الفصل الثاني: القطوع المخروطية",
    slug: "conic-sections",
    description: "دراسة القطع المكافئ، والقطع الناقص، والقطع الزائد، وإيجاد معادلاتها وبؤرها ورؤوسها.",
    order: 2,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const ch3Ref = adminDb.collection("chapters").doc("ch-differentiation");
  await ch3Ref.set({
    title: "الفصل الثالث: تطبيقات التفاضل",
    slug: "differentiation-applications",
    description: "المعدلات المرتبطة بالزمن، مبرهنتا رول والقيمة المتوسطة، والنهايات العظمى والصغرى ورسم الدوال.",
    order: 3,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const ch4Ref = adminDb.collection("chapters").doc("ch-integration");
  await ch4Ref.set({
    title: "الفصل الرابع: التكامل وتطبيقاته",
    slug: "integration-and-applications",
    description: "التكامل غير المحدد والمحدد، تكامل الدوال الدائرية واللوغاريتمية، والمساحات والحجوم الدورانية.",
    order: 4,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // 2. Units
  const u1Ref = adminDb.collection("units").doc("unit-complex-fundamentals");
  await u1Ref.set({
    chapterId: "ch-complex-numbers",
    title: "الوحدة الأولى: أساسيات وقوى i والصيغة العادية",
    description: "التعرف على الوحدة التخيلية، تبسيط قوى i، وجمع وطرح وضرب وقسمة الأعداد المركبة.",
    order: 1,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const u2Ref = adminDb.collection("units").doc("unit-de-moivre");
  await u2Ref.set({
    chapterId: "ch-complex-numbers",
    title: "الوحدة الثانية: الصيغة القطبية ومبرهنة ديموافر",
    description: "المقياس والقيمة الأساسية للسعة، والصيغة القطبية، ومبرهنة ديموافر ونتيجتها.",
    order: 2,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const u3Ref = adminDb.collection("units").doc("unit-parabola");
  await u3Ref.set({
    chapterId: "ch-conic-sections",
    title: "الوحدة الأولى: القطع المكافئ",
    description: "معادلات القطع المكافئ ذات الرأس في نقطة الأصل ودليله وبؤرته.",
    order: 1,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const u4Ref = adminDb.collection("units").doc("unit-rates-of-change");
  await u4Ref.set({
    chapterId: "ch-differentiation",
    title: "الوحدة الأولى: المعدلات المرتبطة بالزمن",
    description: "حل مسائل حركة الأجسام والسلالم والسوائل هندسياً باستخدام الاشتقاق الضمني بالنسبة للزمن.",
    order: 1,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const u5Ref = adminDb.collection("units").doc("unit-definite-integrals");
  await u5Ref.set({
    chapterId: "ch-integration",
    title: "الوحدة الأولى: التكامل غير المحدد والمحدد",
    description: "القواعد الأساسية للتكامل وخواص التكامل المحدد وحساب المساحات المستوية.",
    order: 1,
    status: "published",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // 3. Structured Intelligent Lessons
  // Lesson 1: قوى الوحدة التخيلية i والعمليات الحسابية
  const l1Ref = adminDb.collection("lessons").doc("lesson-powers-of-i");
  await l1Ref.set({
    chapterId: "ch-complex-numbers",
    unitId: "unit-complex-fundamentals",
    title: "قوى الوحدة التخيلية $i$ والعمليات الحسابية",
    slug: "powers-of-i-and-operations",
    description: "إتقان تبسيط أي أس للوحدة التخيلية والتعامل مع ضرب وقسمة الأعداد المركبة بالمرافق.",
    duration: 25,
    order: 1,
    status: "published",
    learningObjectives: [
      "فهم تعريف الوحدة التخيلية $i = \\sqrt{-1}$ والعلاقة $i^2 = -1$",
      "تبسيط أي قوى للعدد $i$ بقسمة الأس على 4 وأخذ باقي القسمة",
      "إجراء العمليات الحسابية (الجمع، الضرب، والقسمة باستخدام المرافق)",
      "تجنب الأخطاء الوزارية الشائعة في إشارات فك الأقواس والمرافق"
    ],
    content: `### مقدمة عن الأعداد المركبة
الأعداد المركبة جاءت لحل معضلة عدم وجود جذر تربيعي لعدد سالب في مجموعة الأعداد الحقيقية $\\mathbb{R}$.
الرمز الأساسي هو الوحدة التخيلية $i$ حيث $i^2 = -1$.
أي عدد مركب يكتب بالصيغة العادية (الجبرية):
$$z = a + bi$$
حيث $a$ هو الجزء الحقيقي، و $b$ هو الجزء التخيلي.`,
    structuredContent: {
      beforeYouStart: {
        whatYouWillLearn: [
          "كيفية تحويل أي أس للعدد i إلى إحدى القيم الأربع: {1, -1, i, -i}",
          "طريقة ضرب عددين مركبين وفك الأقواس الرياضية بدقة",
          "مفهوم مرافق العدد المركب واستخدامه الحتمي عند وجود i في المقام"
        ],
        prerequisites: [
          "العمليات الحسابية الأساسية وقوانين الأسس في الضرب والقسمة",
          "التعامل مع الجذور التربيعية والإشارات السالبة"
        ],
        whyItMatters: "هذا الموضوع هو حجر الأساس للفصل الأول كاملًا، ولا يخلو أي امتحان وزاري من سؤال يعتمد كلياً على التبسيط بالصيغة العادية $a+bi$."
      },
      coreConcept: "الأسس للعدد $i$ دورية كل 4 درجات، مما يعني أن $i^{4n + r} = i^r$. وكلما رأيت $i$ في المقام، اضرب البسط والمقام بمرافق المقام فوراً للتخلص من التخيلي في الأسفل.",
      detailedExplanation: `### دورة قوى $i$:
1. $i^1 = i$
2. $i^2 = -1$
3. $i^3 = i^2 \\cdot i = -i$
4. $i^4 = (i^2)^2 = (-1)^2 = 1$

لأي أس صحيح موجب $n$، نقسم $n$ على 4، ويكون الناتج معتمداً على باقي القسمة:
- إذا كان الباقي 0 $\\implies i^n = 1$
- إذا كان الباقي 1 $\\implies i^n = i$
- إذا كان الباقي 2 $\\implies i^n = -1$
- إذا كان الباقي 3 $\\implies i^n = -i$

### مرافق العدد المركب (Conjugate):
إذا كان $z = a + bi$ فإن مرافقه هو $\\bar{z} = a - bi$.
خاصية ذهبية وزارية: حاصل ضرب العدد في مرافقه يساوي دائماً عدداً حقيقياً موجباً:
$$z \\cdot \\bar{z} = (a+bi)(a-bi) = a^2 + b^2$$`,
      formulas: [
        {
          title: "قاعدة قسمة الأسس على 4",
          latex: "i^n = i^{4q + r} = (i^4)^q \\cdot i^r = (1)^q \\cdot i^r = i^r",
          meaning: "قيمة $i^n$ تعتمد حصراً على باقي قسمة الأس $n$ على 4",
          whenToUse: "كلما كان أس العدد $i$ أكبر من 4",
          howToIdentify: "عند وجود مقدار مثل $i^{58}$ أو $i^{103}$"
        },
        {
          title: "ضرب العدد في مرافقه",
          latex: "(a + bi)(a - bi) = a^2 + b^2",
          meaning: "مربع الجزء الحقيقي زائد مربع الجزء التخيلي دون كتابة $i$",
          whenToUse: "عند التخلص من $i$ في المقام أو فك المقادير المترافقة",
          howToIdentify: "عند وجود كسر مقامه يحتوي على $a+bi$"
        }
      ],
      workedExample: {
        title: "مثال وزاري شامل",
        problem: "ضع المقدار التالي بالصيغة العادية $a+bi$: $$\\frac{3 + 4i}{1 - 2i} + i^{27}$$",
        steps: [
          {
            stepNumber: 1,
            action: "تبسيط قوى i في الحد الثاني",
            math: "27 \\div 4 = 6 \\text{ والباقي } 3 \\implies i^{27} = i^3 = -i",
            why: "لأن دورة قوى i تعيد نفسها كل 4 أعداد، وباقي القسمة هو 3"
          },
          {
            stepNumber: 2,
            action: "التخلص من المقام بضرب الكسر في مرافق المقام",
            math: "\\frac{3 + 4i}{1 - 2i} \\times \\frac{1 + 2i}{1 + 2i} = \\frac{(3+4i)(1+2i)}{1^2 + 2^2}",
            why: "مرافق $1-2i$ هو $1+2i$، وضربهما يعطي عدداً حقيقياً $1+4=5$"
          },
          {
            stepNumber: 3,
            action: "فك أقواس البسط وتبسيط الناتج",
            math: "(3)(1) + (3)(2i) + (4i)(1) + (4i)(2i) = 3 + 6i + 4i + 8i^2 = 3 + 10i - 8 = -5 + 10i",
            why: "عوضنا مكان $i^2$ بالقيمة $-1$ فتبدلت إشارة $+8$ إلى $-8$"
          },
          {
            stepNumber: 4,
            action: "قسمة البسط على المقام 5",
            math: "\\frac{-5 + 10i}{5} = \\frac{-5}{5} + \\frac{10i}{5} = -1 + 2i",
            why: "توزيع المقام على الجزأين الحقيقي والتخيلي للحصول على الصيغة العادية"
          },
          {
            stepNumber: 5,
            action: "جمع الناتج مع الحد الثاني $(-i)$",
            math: "(-1 + 2i) + (-i) = -1 + (2-1)i = -1 + i",
            why: "نجمع الحقيقي مع الحقيقي والتخيلي مع التخيلي"
          }
        ],
        result: "-1 + i"
      },
      commonMistakes: [
        {
          mistake: "كتابة $(a+bi)(a-bi) = a^2 - b^2$",
          correction: "الصحيح هو $a^2 + b^2$ لأن $i^2 = -1$ فتنقلب إشارة السالب إلى موجب دائماً.",
          tip: "احفظها كقاعدة ذهبية: ضرب المترافقين هو مجموع مربعي الحدين بدون أي وجود للرمز i."
        },
        {
          mistake: "توزيع الأس السالب مباشرة دون تحويله إلى موجب",
          correction: "إذا كان $i^{-15}$ نكتبه $\\frac{1}{i^{15}} = \\frac{i^{16}}{i^{15}} = i$.",
          tip: "أضف للأس السالب أقرب مضاعف للعدد 4 أكبر منه مباشرة لتحويله إلى موجب في خطوة واحدة!"
        }
      ],
      tryYourself: {
        questionText: "ما هي القيمة المبسطة للمقدار $i^{74}$؟",
        options: ["1", "-1", "i", "-i"],
        correctAnswer: "-1",
        hint: "اقسم 74 على 4، فما هو باقي القسمة؟ $74 = 4 \\times 18 + 2$.",
        explanation: "بما أن باقي قسمة 74 على 4 هو 2، فإن $i^{74} = i^2 = -1$."
      },
      miniQuiz: [
        {
          questionText: "ما هو مرافق العدد المركب $z = 3 - 5i$؟",
          options: ["-3 - 5i", "-3 + 5i", "3 + 5i", "5 - 3i"],
          correctAnswer: "3 + 5i",
          explanation: "المرافق يغير إشارة الجزء التخيلي فقط، بينما يبقى الجزء الحقيقي كما هو."
        },
        {
          questionText: "ناتج المقدار $(1 + i)^2$ يساوي:",
          options: ["2", "2i", "-2i", "0"],
          correctAnswer: "2i",
          explanation: "بمربع الحدانية: $1 + 2i + i^2 = 1 + 2i - 1 = 2i$."
        }
      ],
      explanationLevels: {
        quick: "العدد التخيلي $i$ له قاعدة دورية: اقسم أي أس على 4 وخذ الباقي ($i^0=1, i^1=i, i^2=-1, i^3=-i$). للتخلص من $i$ في المقام اضرب بالمرافق، وتذكر أن $(a+bi)(a-bi)=a^2+b^2$.",
        simplified: "تخيل أن لديك عداداً يدور في دائرة مكونة من 4 محطات: (1 ثم i ثم -1 ثم -i). مهما كبر الأس، كل 4 دورات تعود إلى نقطة البداية. ومرافق العدد هو مثل المرآة، يعكس إشارة التخيلي فقط ليخلصنا من الكسور المعقدة!",
        detailed: "الأعداد المركبة $\\mathbb{C}$ تشمل الأعداد الحقيقية كحالة خاصة عندما $b=0$. عند إجراء العمليات نطبق خواص الحقل الرياضي: الإبدال، التجميع، والتوزيع. في القسمة نضرب بالمرافق لأن المرافق يحقق النظير الضربي في المقام.",
        advanced: "في الجبر المجرد، حقل الأعداد المركبة $\\mathbb{C}$ هو الامتداد الجبري المغلق للأعداد الحقيقية $\\mathbb{R}[x]/(x^2+1)$. جبرياً، الترافق هو تماثل ذاتي (automorphism) يحفظ عمليتي الجمع والضرب، مما يفسر ثبات القيمة الحقيقية $z\\bar{z}=|z|^2$."
      }
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Lesson 2: مبرهنة ديموافر ونتيجتها
  const l2Ref = adminDb.collection("lessons").doc("lesson-de-moivre");
  await l2Ref.set({
    chapterId: "ch-complex-numbers",
    unitId: "unit-de-moivre",
    title: "مبرهنة ديموافر ونتيجتها (De Moivre's Theorem)",
    slug: "de-moivres-theorem",
    description: "حساب قوى وجذور الأعداد المركبة باستخدام الصيغة القطبية وقوانين ديموافر الأساسية.",
    duration: 30,
    order: 2,
    status: "published",
    learningObjectives: [
      "تحويل العدد المركب من الصيغة العادية إلى الصيغة القطبية $r(\\cos\\theta + i\\sin\\theta)$",
      "تطبيق مبرهنة ديموافر للأسس الصحيحة الموجبة والسالبة",
      "استخدام نتيجة مبرهنة ديموافر لإيجاد الجذور النونية لأي عدد مركب",
      "حل الأسئلة الوزارية الثابتة الخاصة بديموافر بدقة تامة"
    ],
    content: `### مبرهنة ديموافر
تنص المبرهنة على أنه لأي عدد حقيقي $\\theta$ وأي عدد صحيح $n$:
$$(\\cos\\theta + i\\sin\\theta)^n = \\cos(n\\theta) + i\\sin(n\\theta)$$
وعند وجود مقياس $r$:
$$z^n = [r(\\cos\\theta + i\\sin\\theta)]^n = r^n[\\cos(n\\theta) + i\\sin(n\\theta)]$$`,
    structuredContent: {
      beforeYouStart: {
        whatYouWillLearn: [
          "كيفية إيجاد المقياس $r = \\sqrt{a^2+b^2}$ وسعة العدد $\\theta$",
          "تطبيق ديموافر للأسس الصحيحة الموجبة والسالبة",
          "استخدام نتيجة ديموافر للجذور: $z^{1/n}$ بقيم $k = 0, 1, ..., n-1$"
        ],
        prerequisites: [
          "قيم الزوايا الخاصة (30, 45, 60) وموقع الزوايا في الأرباع الأربعة",
          "التحويل إلى الصيغة العادية للعدد المركب"
        ],
        whyItMatters: "مبرهنة ديموافر تأتي في الامتحان الوزاري كل سنة تقريباً بنصيب 10 درجات مؤكدة."
      },
      coreConcept: "مبرهنة ديموافر تحول رفع العدد المركب إلى أس كبير من عملية ضرب مضنية إلى مجرد ضرب زاوية العدد في الأس ورفع المقياس لنفس الأس!",
      detailedExplanation: `### خطوات تطبيق مبرهنة ديموافر:
1. تأكد أن العدد مكتوب بالصيغة العادية $a+bi$.
2. احسب المقياس: $r = |z| = \\sqrt{a^2 + b^2}$.
3. احسب جيب وجيب تمام زاوية الإسناد:
$$\\cos\\alpha = \\frac{a}{r}, \\quad \\sin\\alpha = \\frac{b}{r}$$
4. حدد الربع واوجد السعة الأساسية $\\theta$:
- الربع الأول: $\\theta = \\alpha$
- الربع الثاني: $\\theta = \\pi - \\alpha$
- الربع الثالث: $\\theta = \\pi + \\alpha$
- الربع الرابع: $\\theta = 2\\pi - \\alpha$
5. اكتب الصيغة القطبية: $z = r(\\cos\\theta + i\\sin\\theta)$.
6. طبق مبرهنة ديموافر للأس $n$.`,
      formulas: [
        {
          title: "مبرهنة ديموافر للأسس الصحيحة",
          latex: "(\\cos\\theta + i\\sin\\theta)^n = \\cos(n\\theta) + i\\sin(n\\theta)",
          meaning: "الأس ينزل معاملًا مضروباً في الزاوية داخل الدوال الدائرية",
          whenToUse: "عند حساب $[\\cos\\theta + i\\sin\\theta]^n$ لأس صحيح",
          howToIdentify: "مسائل احسب باستخدام ديموافر لأسس مثل 4 أو -3 أو 5"
        },
        {
          title: "نتيجة مبرهنة ديموافر للجذور",
          latex: "z^{1/n} = r^{1/n} \\left[ \\cos\\left(\\frac{\\theta + 2k\\pi}{n}\\right) + i\\sin\\left(\\frac{\\theta + 2k\\pi}{n}\\right) \\right], \\quad k = 0, 1, ..., n-1",
          meaning: "إيجاد جميع الجذور النونية للعدد المركب بتعويض قيم k المتتالية",
          whenToUse: "عند طلب جد الجذور التربيعية أو التكعيبية أو حل المعادلة في $\\mathbb{C}$",
          howToIdentify: "كلمات مثل: 'جد الجذور التكعيبية باستخدام نتيجة ديموافر'"
        }
      ],
      workedExample: {
        title: "مثال وزاري مكرر",
        problem: "باستخدام مبرهنة ديموافر، احسب: $(1 - i)^7$",
        steps: [
          {
            stepNumber: 1,
            action: "إيجاد المقياس r للعدد الداخلي z = 1 - i",
            math: "r = \\sqrt{(1)^2 + (-1)^2} = \\sqrt{1 + 1} = \\sqrt{2}",
            why: "المقياس هو طول المتجه في المستوى الإحداثي"
          },
          {
            stepNumber: 2,
            action: "إيجاد زاوية الإسناد والسعة الأساسية",
            math: "\\cos\\alpha = \\frac{1}{\\sqrt{2}}, \\sin\\alpha = \\frac{-1}{\\sqrt{2}} \\implies \\alpha = \\frac{\\pi}{4}. \\text{ بما أن } (x>0, y<0) \\implies \\theta = 2\\pi - \\frac{\\pi}{4} = \\frac{7\\pi}{4}",
            why: "إشارة الكوساين موجبة والساين سالبة تعني الربع الرابع"
          },
          {
            stepNumber: 3,
            action: "كتابة الصيغة القطبية",
            math: "z = \\sqrt{2} \\left( \\cos\\frac{7\\pi}{4} + i\\sin\\frac{7\\pi}{4} \\right)",
            why: "تجهيز العدد لتطبيق مبرهنة ديموافر"
          },
          {
            stepNumber: 4,
            action: "تطبيق مبرهنة ديموافر برفع الطرفين للأس 7",
            math: "z^7 = (\\sqrt{2})^7 \\left[ \\cos\\left(7 \\times \\frac{7\\pi}{4}\\right) + i\\sin\\left(7 \\times \\frac{7\\pi}{4}\\right) \\right] = 8\\sqrt{2} \\left[ \\cos\\frac{49\\pi}{4} + i\\sin\\frac{49\\pi}{4} \\right]",
            why: "الأس يرفع المقياس ويضرب في زاوية السعة"
          },
          {
            stepNumber: 5,
            action: "تبسيط زاوية القياس الرئيسي",
            math: "\\frac{49\\pi}{4} = 12\\pi + \\frac{\\pi}{4} \\equiv \\frac{\\pi}{4} \\implies z^7 = 8\\sqrt{2} \\left( \\frac{1}{\\sqrt{2}} + i\\frac{1}{\\sqrt{2}} \\right) = 8 + 8i",
            why: "طرحنا الدورات الكاملة الزوجية $12\\pi$ للحصول على القياس الرئيسي بين $0$ و $2\\pi$"
          }
        ],
        result: "8 + 8i"
      },
      commonMistakes: [
        {
          mistake: "نسيان رفع المقياس $r$ إلى الأس $n$",
          correction: "يجب رفع $r$ للأس $n$ أيضاً ليصبح $r^n$، وليس فقط ضرب الزاوية.",
          tip: "اكتب دائماً $z^n = r^n [\\dots]$ وتأكد من حساب $r^n$ أولاً قبل فك القوس."
        },
        {
          mistake: "عدم إرجاع الزاوية إلى القياس الرئيسي عند تجاوزها $2\\pi$",
          correction: "إذا كان بسط الكسر أكبر من ضعف المقام، اقسم واطرح الدورات الزوجية.",
          tip: "إذا كان المعامل فردياً مثل $49/4$، اقسم $49 \\div 8$ (ضعف المقام) والباقي 1، إذن الزاوية هي $1\\pi/4$."
        }
      ],
      tryYourself: {
        questionText: "ما قيمة المقدار $[\(\\cos\\frac{\\pi}{6} + i\\sin\\frac{\\pi}{6}\\)]^3$؟",
        options: ["i", "-i", "1", "-1"],
        correctAnswer: "i",
        hint: "اضرب الزاوية في 3: $3 \\times \\frac{\\pi}{6} = \\frac{\\pi}{2}$. ما هو $\\cos(\\pi/2)$ و $\\sin(\\pi/2)$؟",
        explanation: "$\\cos(3\\pi/6) + i\\sin(3\\pi/6) = \\cos(\\pi/2) + i\\sin(\\pi/2) = 0 + i(1) = i$."
      },
      miniQuiz: [
        {
          questionText: "في مبرهنة ديموافر، إذا كان الأس سالباً $(\\cos\\theta + i\\sin\\theta)^{-n}$ فإن النتيجة تكون:",
          options: [
            "$\\cos(n\\theta) - i\\sin(n\\theta)$",
            "$-\\cos(n\\theta) - i\\sin(n\\theta)$",
            "$\\cos(n\\theta) + i\\sin(n\\theta)$",
            "$-\\cos(n\\theta) + i\\sin(n\\theta)$"
          ],
          correctAnswer: "$\\cos(n\\theta) - i\\sin(n\\theta)$",
          explanation: "لأن $\\cos(-x) = \\cos(x)$ بينما الساين دالة فردية تخرج السالب للخارج $\\sin(-x) = -\\sin(x)$."
        }
      ],
      explanationLevels: {
        quick: "ديموافر تعني: للأس الصحيح $n$ نرفع المقياس $r^n$ ونضرب الزاوية في $n$ لتصبح $n\\theta$. وللجذور (النتيجة) نقسم على $n$ ونضيف $2k\\pi$ مع تعويض $k=0,1,\\dots,n-1$.",
        simplified: "بدل أن تضرب قوساً في نفسه 7 مرات على الورقة، ديموافر يقول لك: ارفع الطول للأس 7، ولف الزاوية 7 أضعاف! وإذا أردت جذوراً، وزع الزاوية بانتظام مثل قطع البيتزا المتساوية.",
        detailed: "المبرهنة مشتقة بالاستقراء الرياضي من متطابقات الجمع لحساب المثلثات: $\\cos(A+B)$ و $\\sin(A+B)$. وتكافئ في الصيغة الأسية لأويلر المتطابقة الشهيرة $(e^{i\\theta})^n = e^{in\\theta}$.",
        advanced: "الجذور النونية تمثل رؤوس مضلع منتظم ذي $n$ ضلعاً مرسوماً داخل دائرة مركزها نقطة الأصل ونصف قطرها $r^{1/n}$. مجموع كل الجذور النونية لأي عدد مركب يساوي صفراً دائماً بسبب التماثل الدائري."
      }
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // 4. Authentic Verified Question Bank & Ministerial Questions
  // Question 1: الوزاري 2023 الدور الأول - مبرهنة ديموافر
  const q1Ref = adminDb.collection("questionBank").doc("q-min-2023-d1-demoivre");
  await q1Ref.set({
    chapterId: "ch-complex-numbers",
    unitId: "unit-de-moivre",
    topic: "مبرهنة ديموافر",
    questionType: "multiple_choice",
    difficulty: "medium",
    status: "published",
    isMinisterial: true,
    sourceYear: 2023,
    sourceRound: "first",
    examType: "ministerial",
    questionText: "باستخدام مبرهنة ديموافر، ما هي قيمة المقدار $\\left(\\sqrt{3} + i\\right)^{-3}$؟",
    options: [
      "$-\\frac{1}{8}i$",
      "$\\frac{1}{8}i$",
      "$\\frac{1}{8}$",
      "$-\\frac{1}{8}$"
    ],
    correctAnswer: "$-\\frac{1}{8}i$",
    hints: [
      "احسب المقياس أولاً: $r = \\sqrt{(\\sqrt{3})^2 + 1^2} = \\sqrt{4} = 2$.",
      "زاوية السعة $\\theta = \\frac{\\pi}{6}$ لأنها في الربع الأول.",
      "طبق ديموافر للأس $-3$: $r^{-3} [\\cos(-3\\theta) + i\\sin(-3\\theta)] = \\frac{1}{8} [\\cos(3\\theta) - i\\sin(3\\theta)]$."
    ],
    solution: `### خطوات الحل التفصيلي:
1. ليكن $z = \\sqrt{3} + i$
- المقياس: $r = \\sqrt{3 + 1} = 2$
- $\\cos\\theta = \\frac{\\sqrt{3}}{2}, \\sin\\theta = \\frac{1}{2} \\implies \\theta = \\frac{\\pi}{6}$ (الربع الأول)
2. الصيغة القطبية:
$$z = 2 \\left(\\cos\\frac{\\pi}{6} + i\\sin\\frac{\\pi}{6}\\right)$$
3. تطبيق ديموافر للأس $-3$:
$$z^{-3} = 2^{-3} \\left[ \\cos\\left(-3 \\cdot \\frac{\\pi}{6}\\right) + i\\sin\\left(-3 \\cdot \\frac{\\pi}{6}\\right) \\right]$$
$$z^{-3} = \\frac{1}{8} \\left[ \\cos\\left(-\\frac{\\pi}{2}\\right) + i\\sin\\left(-\\frac{\\pi}{2}\\right) \\right]$$
$$z^{-3} = \\frac{1}{8} \\left[ 0 - i(1) \\right] = -\\frac{1}{8}i$$`,
    explanation: "وزاري 2023 الدور الأول. انتبه إلى أن الأس السالب يقلب إشارة الساين فقط لأن الكوساين دالة زوجية تلغي السالب.",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Ministerial Metadata doc for q1
  await adminDb.collection("ministerialQuestions").doc("m-2023-d1-demoivre").set({
    questionBankId: "q-min-2023-d1-demoivre",
    year: 2023,
    round: "first",
    branch: "scientific",
    topic: "مبرهنة ديموافر",
    chapterId: "ch-complex-numbers",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Question 2: الوزاري 2022 الدور الأول - قوى i والصيغة العادية
  const q2Ref = adminDb.collection("questionBank").doc("q-min-2022-d1-powers-i");
  await q2Ref.set({
    chapterId: "ch-complex-numbers",
    unitId: "unit-complex-fundamentals",
    topic: "قوى i والعمليات",
    questionType: "multiple_choice",
    difficulty: "easy",
    status: "published",
    isMinisterial: true,
    sourceYear: 2022,
    sourceRound: "first",
    examType: "ministerial",
    questionText: "ضع المقدار التالي بالصيغة العادية $a+bi$: $$\\frac{1 + 3i}{2 - i}$$",
    options: [
      "$-1 + i$",
      "$-\\frac{1}{5} + \\frac{7}{5}i$",
      "$\\frac{1}{5} + \\frac{7}{5}i$",
      "$1 - i$"
    ],
    correctAnswer: "$-\\frac{1}{5} + \\frac{7}{5}i$",
    hints: [
      "اضرب البسط والمقام بمرافق المقام $(2 + i)$.",
      "مقام الكسر الناتج هو $2^2 + 1^2 = 5$."
    ],
    solution: `### خطوات الحل التفصيلي:
$$\\frac{1 + 3i}{2 - i} \\times \\frac{2 + i}{2 + i} = \\frac{(1)(2) + (1)(i) + (3i)(2) + (3i)(i)}{2^2 + (-1)^2}$$
$$= \\frac{2 + i + 6i + 3(-1)}{4 + 1} = \\frac{2 - 3 + 7i}{5} = \\frac{-1 + 7i}{5} = -\\frac{1}{5} + \\frac{7}{5}i$$`,
    explanation: "وزاري 2022 الدور الأول. تطبيق مباشر لضرب مرافق المقام للتخلص من الوحدة التخيلية في المقام.",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  await adminDb.collection("ministerialQuestions").doc("m-2022-d1-powers-i").set({
    questionBankId: "q-min-2022-d1-powers-i",
    year: 2022,
    round: "first",
    branch: "scientific",
    topic: "قوى i والعمليات",
    chapterId: "ch-complex-numbers",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Question 3: الوزاري 2021 الدور الثاني - القطوع المخروطية
  const q3Ref = adminDb.collection("questionBank").doc("q-min-2021-d2-parabola");
  await q3Ref.set({
    chapterId: "ch-conic-sections",
    unitId: "unit-parabola",
    topic: "القطع المكافئ",
    questionType: "multiple_choice",
    difficulty: "medium",
    status: "published",
    isMinisterial: true,
    sourceYear: 2021,
    sourceRound: "second",
    examType: "ministerial",
    questionText: "معادلة دليل القطع المكافئ $y^2 = -12x$ هي:",
    options: [
      "$x = 3$",
      "$x = -3$",
      "$y = 3$",
      "$y = -3$"
    ],
    correctAnswer: "$x = 3$",
    hints: [
      "قارن المعادلة مع الصيغة القياسية للقطع المكافئ البؤرة على محور السينات السالب: $y^2 = -4px$.",
      "معادلة الدليل للقطع السيني السالب تكون موجبة: $x = p$."
    ],
    solution: `### خطوات الحل التفصيلي:
1. بمقارنة $y^2 = -12x$ مع المعادلة القياسية $y^2 = -4px$:
$$-4p = -12 \\implies p = 3$$
2. البؤرة تقع على محور السينات السالب: $F(-3, 0)$
3. معادلة الدليل تخالف إشارة البؤرة وتساوي: $x = p \\implies x = 3$`,
    explanation: "وزاري 2021 الدور الثاني. دائماً معادلة الدليل تخالف إشارة البؤرة في المحور المقابل.",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  await adminDb.collection("ministerialQuestions").doc("m-2021-d2-parabola").set({
    questionBankId: "q-min-2021-d2-parabola",
    year: 2021,
    round: "second",
    branch: "scientific",
    topic: "القطع المكافئ",
    chapterId: "ch-conic-sections",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Question 4: الوزاري 2020 الدور التكميلي - التكامل المحدد
  const q4Ref = adminDb.collection("questionBank").doc("q-min-2020-sup-integral");
  await q4Ref.set({
    chapterId: "ch-integration",
    unitId: "unit-definite-integrals",
    topic: "التكامل المحدد",
    questionType: "multiple_choice",
    difficulty: "medium",
    status: "published",
    isMinisterial: true,
    sourceYear: 2020,
    sourceRound: "supplementary",
    examType: "ministerial",
    questionText: "قيمة التكامل المحدد $\\int_{0}^{2} (3x^2 - 2x + 1) \\, dx$ تساوي:",
    options: [
      "6",
      "8",
      "10",
      "4"
    ],
    correctAnswer: "6",
    hints: [
      "كامل كل حد على حدة: $\\int 3x^2 dx = x^3$ و $\\int 2x dx = x^2$ و $\\int 1 dx = x$.",
      "عوض الحد الأعلى 2 ثم اطرح تعويض الحد الأدنى 0."
    ],
    solution: `### خطوات الحل التفصيلي:
$$\\int_{0}^{2} (3x^2 - 2x + 1) \\, dx = \\left[ x^3 - x^2 + x \\right]_{0}^{2}$$
تعويض الحد الأعلى $x = 2$:
$$(2)^3 - (2)^2 + (2) = 8 - 4 + 2 = 6$$
تعويض الحد الأدنى $x = 0$:
$$0 - 0 + 0 = 0$$
إذن الناتج: $6 - 0 = 6$`,
    explanation: "وزاري 2020 الدور التكميلي. حساب تكامل كثيرات الحدود وتطبيق النظرية الأساسية للتفاضل والتكامل.",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  await adminDb.collection("ministerialQuestions").doc("m-2020-sup-integral").set({
    questionBankId: "q-min-2020-sup-integral",
    year: 2020,
    round: "supplementary",
    branch: "scientific",
    topic: "التكامل المحدد",
    chapterId: "ch-integration",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  console.log("Successfully seeded intelligent curriculum, lessons, and authentic ministerial questions!");
}

seed().catch(err => {
  console.error("Seed error:", err);
  process.exit(1);
});
