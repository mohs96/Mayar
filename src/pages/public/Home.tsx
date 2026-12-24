import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Sparkles,
  BookOpenCheck,
  FileCheck2,
  ShieldCheck,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { useAuthStore } from '../../store/authStore';

interface SolutionStep {
  title: string;
  mathLatex: string;
  note: string;
}

interface MinisterialTopic {
  id: 'demoivre' | 'conics' | 'rates' | 'integration';
  tabLabel: string;
  chapterMeta: string;
  questionMarkdown: string;
  trap: {
    title: string;
    wrongLatex: string;
    wrongReason: string;
    correctRule: string;
  };
  steps: SolutionStep[];
  socratic: {
    studentAttempt: string;
    aiQuestion: string;
    followUpPrompt: string;
    secondHint: string;
  };
}

const MINISTERIAL_TOPICS: MinisterialTopic[] = [
  {
    id: 'demoivre',
    tabLabel: 'ديموافر',
    chapterMeta: 'الفصل الأول · الأعداد المركبة · وزاري 2023 · الدور الأول',
    questionMarkdown:
      'جد الجذور التكعيبية للعدد المركب $z = -8i$ باستخدام نتيجة مبرهنة ديموافر.',
    trap: {
      title: 'خطأ شائع في تحديد السعة الأساسية وتكرار الزاوية',
      wrongLatex: '\\theta = \\frac{\\pi}{2} \\quad \\text{أو} \\quad \\cos\\!\\left(\\frac{\\theta}{3}\\right) \\text{ فقط}',
      wrongReason:
        'يفترض الطالب أن العدد $z = -8i$ يقع في الربع الأول أو على المحور التخيلي الموجب، أو ينسى إضافة الدورة $2\\pi k$ قبل القسمة على $3$ فيخسر جذرين كاملين من درجة السؤال.',
      correctRule:
        'بما أن الجزء الحقيقي صفر والجزء التخيلي سالب ($-8i$)، فإن السعة الأساسية تقع على المحور التخيلي السالب $\\theta = \\frac{3\\pi}{2}$، وتُضاف $2\\pi k$ لكل $k \\in \\{0, 1, 2\\}$.',
    },
    steps: [
      {
        title: 'حساب المقياس والسعة الأساسية',
        mathLatex: 'z = 0 - 8i \\implies r = \\sqrt{0^2 + (-8)^2} = 8, \\quad \\theta = \\frac{3\\pi}{2}',
        note: 'العدد يقع على المحور الصادي السالب، لذا الزاوية القياسية ثلاث أرباع الدورة.',
      },
      {
        title: 'تطبيق صيغة نتيجة ديموافر للجذور التكعيبية',
        mathLatex:
          'z^{\\frac{1}{3}} = 8^{\\frac{1}{3}}\\left[\\cos\\!\\left(\\frac{\\frac{3\\pi}{2} + 2\\pi k}{3}\\right) + i\\sin\\!\\left(\\frac{\\frac{3\\pi}{2} + 2\\pi k}{3}\\right)\\right]',
        note: 'نأخذ الجذر التكعيبي للمقياس ($2$) ونجهز الزاوية لقيم $k = 0, 1, 2$.',
      },
      {
        title: 'التعويض عند $k = 0$ و $k = 1$',
        mathLatex:
          'z_1 = 2\\left(\\cos\\frac{\\pi}{2} + i\\sin\\frac{\\pi}{2}\\right) = 2i, \\quad z_2 = 2\\left(\\cos\\frac{7\\pi}{6} + i\\sin\\frac{7\\pi}{6}\\right) = -\\sqrt{3} - i',
        note: 'انتبه لإشارة الزاوية $\\frac{7\\pi}{6}$ في الربع الثالث: كلا الجيب وجيب التمام سالبان.',
      },
      {
        title: 'التعويض عند $k = 2$ ومجموعة الجذور',
        mathLatex:
          'z_3 = 2\\left(\\cos\\frac{11\\pi}{6} + i\\sin\\frac{11\\pi}{6}\\right) = \\sqrt{3} - i',
        note: 'مجموعة الحل النهائية تتكون من ثلاثة جذور متناظرة على دائرة نصف قطرها $2$.',
      },
    ],
    socratic: {
      studentAttempt: 'كتبتُ $r = 8$، لكن هل أختار الزاوية $\\frac{\\pi}{2}$ أم $\\frac{3\\pi}{2}$؟',
      aiQuestion:
        'تخيّل النقطة $(0, -8)$ على المستوى الديكارتي. عندما تتجه من المحور السيني الموجب عكس عقارب الساعة حتى تصل إلى المحور الصادي السالب، كم زاوية قائمة قد قطعت؟',
      followUpPrompt: 'أحتاج تلميحاً إضافياً لتوزيع الزاوية',
      secondHint:
        'بعد أن تثبّت الزاوية الأساسية، تذكّر أن الجذر التكعيبي يعني ٣ مواضع متساوية البُعد حول الدائرة الكاملة. ما المقدار الذي نضيفه قبل القسمة على $3$ كي لا نكتفي بجذر واحد؟',
    },
  },
  {
    id: 'conics',
    tabLabel: 'القطوع المخروطية',
    chapterMeta: 'الفصل الثاني · القطوع المخروطية · وزاري 2022 · الدور الثاني',
    questionMarkdown:
      'جد معادلة القطع الزائد الذي بؤرتاه هما بؤرتا القطع الناقص $\\frac{x^2}{25} + \\frac{y^2}{9} = 1$، وطول محوره الحقيقي $6$ وحدات.',
    trap: {
      title: 'الخلط بين العلاقة الجوهرية في الناقص والزائد',
      wrongLatex: 'b_h^2 = c_h^2 + a_h^2 = 16 + 9 = 25',
      wrongReason:
        'ينقل الطالب إشارة العلاقة من القطع الناقص خطأً إلى القطع الزائد، فيجمع $c^2 + a^2$ بدلاً من طرح $c^2 - a^2$ لإيجاد $b^2$.',
      correctRule:
        'في القطع الزائد دائماً البؤرة أبعد من الرأس ($c > a$)، لذا نستخدم $c^2 = a^2 + b^2 \\implies b^2 = c^2 - a^2$.',
    },
    steps: [
      {
        title: 'استخراج بؤرتي القطع الناقص',
        mathLatex: 'a_e^2 = 25, \\; b_e^2 = 9 \\implies c_e^2 = 25 - 9 = 16 \\implies c = 4',
        note: 'المقام الأكبر تحت $x^2$، لذا البؤرتان تقعان على محور السينات $(\\pm 4, 0)$.',
      },
      {
        title: 'نقل المعلومة الرابطة إلى القطع الزائد',
        mathLatex: 'c_h = c_e = 4 \\implies c_h^2 = 16 \\quad (\\text{على محور السينات})',
        note: 'عبارة «بؤرتاه هما بؤرتا الناقص» تنقل قيمة $c$ وموقع المحور معاً.',
      },
      {
        title: 'إيجاد $a_h^2$ و $b_h^2$ للقطع الزائد',
        mathLatex: '2a_h = 6 \\implies a_h = 3 \\implies a_h^2 = 9 \\implies b_h^2 = 16 - 9 = 7',
        note: 'تحقق سريعاً: هل $c_h^2 = a_h^2 + b_h^2$؟ نعم، $16 = 9 + 7$.',
      },
      {
        title: 'كتابة المعادلة القياسية',
        mathLatex: '\\frac{x^2}{9} - \\frac{y^2}{7} = 1',
        note: 'في القطع الزائد السيني يبدأ الطرح بـ $\\frac{x^2}{a^2}$ دائماً.',
      },
    ],
    socratic: {
      studentAttempt: 'استخرجتُ $c = 4$ و $a = 3$، الآن كيف أجد $b^2$ دون أن أخطئ في الإشارة؟',
      aiQuestion:
        'فكّر هندسياً: في القطع الزائد، أيهما أبعد عن نقطة الأصل؛ الرأس $a$ أم البؤرة $c$؟ وما العلاقة التي تجعل الأطول هو مجموع مربعَي الآخرين؟',
      followUpPrompt: 'أحتاج تلميحاً إضافياً للمعادلة القياسية',
      secondHint:
        'بعد أن تتأكد من قيمة $b^2$، اسأل نفسك: إذا كانت البؤرتان على محور السينات، فأي حدٍّ يحمل الإشارة الموجبة في معادلة القطع الزائد: $x^2$ أم $y^2$؟',
    },
  },
  {
    id: 'rates',
    tabLabel: 'المعدلات الزمنية',
    chapterMeta: 'الفصل الثالث · التفاضل · وزاري 2024 · الدور الأول',
    questionMarkdown:
      'سلّم طوله $10\\,\\text{m}$ يستند طرفه الأسفل على أرض أفقية والعلوي على حائط رأسي. فإذا انزلق الطرف الأسفل مبتعداً بسرعة $2\\,\\text{m/s}$، جد معدل انزلاق الطرف العلوي عندما يكون البعد الأسفل $x = 6\\,\\text{m}$.',
    trap: {
      title: 'تعويض القيم اللحظية قبل الاشتقاق الزمني',
      wrongLatex: '6^2 + y^2 = 100 \\implies \\frac{d}{dt}(36 + y^2) = 0',
      wrongReason:
        'يعوّض الطالب $x = 6$ داخل علاقة فيثاغورس قبل أن يشتقها، فيعامل $x$ كأنه ثابت وتختفي سرعته $\\frac{dx}{dt}$ تماماً من المعادلة.',
      correctRule:
        'لا يُعوَّض في العلاقة قبل الاشتقاق سوى الثابت الحقيقي (هنا طول السلّم $10$). أما $x$ و $y$ فهما متغيران لا يُعوّضان إلا بعد الاشتقاق بالنسبة إلى $t$.',
    },
    steps: [
      {
        title: 'بناء العلاقة الهندسية الأساسية',
        mathLatex: 'x^2 + y^2 = 10^2 = 100',
        note: 'طول السلّم ثابت دائم، بينما تتغير المسافتان $x$ و $y$ بمرور الزمن.',
      },
      {
        title: 'الاشتقاق الضمني بالنسبة إلى الزمن $t$',
        mathLatex: '2x\\frac{dx}{dt} + 2y\\frac{dy}{dt} = 0 \\implies x\\frac{dx}{dt} + y\\frac{dy}{dt} = 0',
        note: 'قسمنا الطرفين على $2$ لتبسيط الحساب وتقليل احتمال الخطأ العددي.',
      },
      {
        title: 'إيجاد القيمة اللحظية للمتغير $y$ عند $x = 6$',
        mathLatex: '6^2 + y^2 = 100 \\implies y^2 = 64 \\implies y = 8\\,\\text{m}',
        note: 'بعد الاشتقاق فقط نستخدم علاقة اللحظة لحساب البعد الرأسي.',
      },
      {
        title: 'التعويض وحساب معدل الانزلاق',
        mathLatex:
          '6(2) + 8\\frac{dy}{dt} = 0 \\implies \\frac{dy}{dt} = -\\frac{12}{8} = -\\frac{3}{2}\\,\\text{m/s}',
        note: 'الإشارة السالبة تؤكد أن الارتفاع يتناقص، أي معدل الانزلاق $1.5\\,\\text{m/s}$ نحو الأسفل.',
      },
    ],
    socratic: {
      studentAttempt: 'لديّ طول السلّم $10$ و $x = 6$، هل أضع الرقمين معاً الآن في فيثاغورس؟',
      aiQuestion:
        'سؤال جوهري: إذا كان الطرف الأسفل ينزلق، فهل تبقى المسافة $x = 6$ ثابتة بعد ثانية واحدة أم تتغير؟ وما الذي يبقى ثابتاً طوال الحركة؟',
      followUpPrompt: 'أحتاج تلميحاً عن إشارة الناتج',
      secondHint:
        'عندما يبتعد الطرف الأسفل عن الحائط، فإن الطرف العلوي ينخفض. فهل تتوقع أن تكون إشارة $\\frac{dy}{dt}$ موجبة أم سالبة؟',
    },
  },
  {
    id: 'integration',
    tabLabel: 'التكامل',
    chapterMeta: 'الفصل الرابع · التكامل · وزاري 2023 · الدور الثاني',
    questionMarkdown:
      'جد المساحة المحددة بمنحني الدالة $f(x) = x^2 - 4$ ومحور السينات على الفترة $[0, 3]$.',
    trap: {
      title: 'إهمال تجزئة الفترة عند نقطة التقاطع الداخلية',
      wrongLatex: 'A = \\int_0^3 (x^2 - 4)\\,dx = \\left[\\frac{x^3}{3} - 4x\\right]_0^3 = -3',
      wrongReason:
        'يحسب الطالب التكامل مباشرةً من $0$ إلى $3$ فيطرح التكامل السالب من الموجب ويحصل على مساحة سالبة غير منطقية.',
      correctRule:
        'لإيجاد المساحة الهندسية، نُصفّر الدالة أولاً، ثم نجزئ الفترة عند كل جذر يقع داخل الفترة المفتوحة $(a, b)$ ونأخذ القيمة المطلقة لكل جزء قبل الجمع.',
    },
    steps: [
      {
        title: 'إيجاد تقاطعات المنحني مع محور السينات',
        mathLatex: 'x^2 - 4 = 0 \\implies x = \\pm 2',
        note: 'الجذر $x = 2$ يقع داخل $(0, 3)$ فيجزئ الفترة، أما $x = -2$ فيُهمل.',
      },
      {
        title: 'تجزئة التكامل إلى فترتين مع القيمة المطلقة',
        mathLatex:
          'A = \\left|\\int_0^2 (x^2 - 4)\\,dx\\right| + \\left|\\int_2^3 (x^2 - 4)\\,dx\\right|',
        note: 'الدالة سالبة على $(0, 2)$ وموجبة على $(2, 3)$.',
      },
      {
        title: 'حساب قيمة التكامل على كل فترة جزئية',
        mathLatex:
          'A_1 = \\left[\\frac{x^3}{3} - 4x\\right]_0^2 = -\\frac{16}{3}, \\quad A_2 = \\left[\\frac{x^3}{3} - 4x\\right]_2^3 = \\frac{7}{3}',
        note: 'لاحظ أن $A_1$ سالب لأنه يقع تحت محور السينات.',
      },
      {
        title: 'جمع القيم المطلقة للمساحة الكلية',
        mathLatex:
          'A = \\left|-\\frac{16}{3}\\right| + \\left|\\frac{7}{3}\\right| = \\frac{23}{3}\\;\\text{unit}^2',
        note: 'المساحة الهندسية دائماً كمية موجبة ولا تُختزل بالإشارة.',
      },
    ],
    socratic: {
      studentAttempt: 'لماذا لا أستطيع حساب التكامل دفعة واحدة من $0$ إلى $3$؟',
      aiQuestion:
        'جرّب اختبار إشارة $f(x) = x^2 - 4$ عند $x = 1$ ثم عند $x = 2.5$. إذا كان جزء من المنحني تحت محور السينات وآخر فوقه، ماذا يفعل التكامل الواحد بينهما؟',
      followUpPrompt: 'أحتاج تلميحاً عن خطوة البدء',
      secondHint:
        'قبل كتابة علامة التكامل، ما المعادلة التي تحلها لتكتشف النقطة الدقيقة التي يعبر عندها المنحني محور السينات؟ وتأكد أي حلٍّ ينتمي إلى $(0, 3)$.',
    },
  },
];

const CHAPTER_BLUEPRINT_PREVIEW = [
  { name: 'الأعداد المركبة', percent: 84, label: 'متقن' },
  { name: 'القطوع المخروطية', percent: 72, label: 'متقدم' },
  { name: 'التفاضل والمعدلات', percent: 58, label: 'قيد التثبيت' },
  { name: 'التكامل والمساحات', percent: 91, label: 'جاهز للوزاري' },
];

const PARENT_WEEKLY_RHYTHM = [
  { day: 'السبت', minutes: 95, status: 'مكتمل' },
  { day: 'الأحد', minutes: 80, status: 'مكتمل' },
  { day: 'الإثنين', minutes: 110, status: 'مكتمل' },
  { day: 'الثلاثاء', minutes: 65, status: 'مكتمل' },
  { day: 'الأربعاء', minutes: 45, status: 'خفيف' },
  { day: 'الخميس', minutes: 105, status: 'مكتمل' },
];

function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      {!imgFailed ? (
        <img
          src="/logo.png"
          alt="شعار مِعيار"
          onError={() => setImgFailed(true)}
          className={`${dim} rounded-lg object-contain shrink-0`}
          referrerPolicy="no-referrer"
        />
      ) : (
        <span
          className={`${dim} rounded-lg bg-[#4D3C82] border border-[#8B85C9]/40 flex items-center justify-center shrink-0`}
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className="w-5 h-5"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M6 24V10L16 19L26 10V24"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="9" r="2.2" fill="#F0B775" />
          </svg>
        </span>
      )}
      <span className="font-cairo font-black text-lg sm:text-xl tracking-tight text-[#1E1B3A] whitespace-nowrap shrink-0">
        مِعيار
      </span>
    </span>
  );
}

export function Home() {
  const { user, isAuthenticated } = useAuthStore();

  const [activeTopicId, setActiveTopicId] = useState<MinisterialTopic['id']>('demoivre');
  const [activeLensMode, setActiveLensMode] = useState<'trap' | 'steps' | 'socratic'>('trap');
  const [stepIndex, setStepIndex] = useState(0);
  const [showSecondHint, setShowSecondHint] = useState(false);
  const [perspective, setPerspective] = useState<'student' | 'parent'>('student');

  const activeTopic =
    MINISTERIAL_TOPICS.find((t) => t.id === activeTopicId) || MINISTERIAL_TOPICS[0];
  const currentStep = activeTopic.steps[stepIndex] || activeTopic.steps[0];

  const dashboardPath =
    user?.role === 'student'
      ? '/student'
      : user?.role === 'parent'
      ? '/parent'
      : user?.role === 'supervisor'
      ? '/supervisor'
      : '/admin';

  const handleTopicChange = (id: MinisterialTopic['id']) => {
    setActiveTopicId(id);
    setStepIndex(0);
    setShowSecondHint(false);
  };

  const handleModeChange = (mode: 'trap' | 'steps' | 'socratic') => {
    setActiveLensMode(mode);
    if (mode !== 'socratic') {
      setShowSecondHint(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7FC] text-[#1E1B3A] font-tajawal selection:bg-[#F0B775]/30 overflow-x-clip"
      >
        {/* Minimalist Floating Architectural Header */}
        <header className="sticky top-0 z-50 bg-[#F8F7FC]/88 backdrop-blur-md border-b border-[#8B85C9]/20 pt-safe">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-4 sm:gap-8">
            <Link to="/" className="shrink-0 focus-visible:outline-[#4D3C82] rounded-lg">
              <BrandMark />
            </Link>

            <nav className="hidden md:flex items-center gap-8 text-sm font-bold text-[#4E4A6E]">
              <a
                href="#live-lab"
                className="hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#8B85C9]"
              >
                المختبر الحي
              </a>
              <a
                href="#perspectives"
                className="hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#8B85C9]"
              >
                للطالب وولي الأمر
              </a>
            </nav>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {!isAuthenticated ? (
                <>
                  <Link
                    to="/login"
                    className="min-h-[44px] inline-flex items-center px-3 py-2 text-sm font-bold text-[#4E4A6E] hover:text-[#1E1B3A] transition-colors whitespace-nowrap shrink-0"
                  >
                    دخول
                  </Link>
                  <Link
                    to="/activate"
                    className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
                  >
                    تفعيل الاشتراك
                  </Link>
                </>
              ) : (
                <Link
                  to={dashboardPath}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
                >
                  <span>الدخول إلى مساحتك</span>
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* Hero Section — Interactive Live Math Sandbox */}
        <section
          id="live-lab"
          className="relative scroll-mt-20 border-b border-[#8B85C9]/20 overflow-hidden"
        >
          {/* Architectural Cartesian Blueprint Grid & Faint Golden-Ratio Arc */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(139, 133, 201, 0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(139, 133, 201, 0.12) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
            }}
          />
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-24 w-[620px] h-[620px] opacity-[0.18] hidden sm:block"
            viewBox="0 0 600 600"
            fill="none"
          >
            <circle cx="300" cy="300" r="240" stroke="#8B85C9" strokeWidth="1" />
            <circle cx="300" cy="300" r="148" stroke="#8B85C9" strokeWidth="0.9" strokeDasharray="4 6" />
            <path d="M 60 300 H 540 M 300 60 V 540" stroke="#8B85C9" strokeWidth="0.9" />
            <path d="M 300 300 A 148 148 0 0 1 448 152" stroke="#F0B775" strokeWidth="1.4" />
            <path d="M 152 448 Q 300 152 448 300" stroke="#4D3C82" strokeWidth="1" strokeOpacity="0.65" />
          </svg>

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              {/* Right Editorial Statement (RTL Start) */}
              <div className="lg:col-span-5 space-y-6 lg:pt-6">
                <p className="text-xs sm:text-sm font-bold text-[#4D3C82]">
                  رياضيات السادس الإعدادي العلمي · المنهج العراقي
                </p>

                <h1
                  className="font-cairo font-black text-[#1E1B3A] leading-[1.22] tracking-tight"
                  style={{ fontSize: 'clamp(2rem, 3.6vw, 3.15rem)', textWrap: 'balance' }}
                >
                  الرياضيات لا تُحفظ.
                  <br />
                  تُفكَّك بدقة، وتُحسم في الامتحان.
                </h1>

                <p className="text-base sm:text-[1.0625rem] text-[#4E4A6E] leading-[1.8] max-w-xl">
                  منصة معمارية تكشف لك الفخاخ الوزارية قبل أن تقع فيها، وتُشرّح كل مسألة خطوة بخطوة، وتوجّهك سقراطياً حتى تصل إلى الـ ١٠٠ بثقة هادئة.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                  {!isAuthenticated ? (
                    <>
                      <Link
                        to="/activate"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-6 py-3 text-base font-bold transition-colors whitespace-nowrap shrink-0"
                      >
                        <KeyRound className="w-4 h-4 text-[#F0B775] shrink-0" />
                        <span>فعّل كود اشتراكك</span>
                      </Link>
                      <Link
                        to="/login"
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-[#F3F1FA] text-[#1E1B3A] border border-[#8B85C9]/45 px-6 py-3 text-base font-bold transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>دخول الطالب</span>
                        <ArrowLeft className="w-4 h-4 shrink-0" />
                      </Link>
                    </>
                  ) : (
                    <Link
                      to={dashboardPath}
                      className="min-h-[48px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-7 py-3 text-base font-bold transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>الدخول إلى مساحتك</span>
                      <ArrowLeft className="w-4 h-4 text-[#F0B775] shrink-0" />
                    </Link>
                  )}
                </div>

                <div className="pt-5 border-t border-[#8B85C9]/25 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#5E597D]">
                  <span>الفصول الستة كاملة</span>
                  <span aria-hidden="true" className="text-[#8B85C9]">·</span>
                  <span>أرشيف وزاري مصنّف</span>
                  <span aria-hidden="true" className="text-[#8B85C9]">·</span>
                  <span>توجيه سقراطي ذكي</span>
                </div>
              </div>

              {/* Left Interactive Miyar Lens (Live Math Sandbox) */}
              <div className="lg:col-span-7">
                <div className="bg-white rounded-2xl border border-[#DDD9EE] shadow-[0_18px_48px_-20px_rgba(77,60,130,0.18)] overflow-hidden">
                  {/* Console Header & Topic Switcher */}
                  <div className="px-4 sm:px-6 pt-5 pb-4 bg-[#FBFAFE] border-b border-[#E7E3F3] space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-cairo font-bold text-sm text-[#1E1B3A]">
                        المختبر المعماري الحي
                      </span>
                      <span className="text-xs text-[#645F85] truncate">
                        {activeTopic.chapterMeta}
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                      role="tablist"
                      aria-label="اختيار موضوع وزاري"
                    >
                      {MINISTERIAL_TOPICS.map((topic) => {
                        const isSelected = topic.id === activeTopic.id;
                        return (
                          <button
                            key={topic.id}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            onClick={() => handleTopicChange(topic.id)}
                            className={`relative min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              isSelected
                                ? 'bg-[#4D3C82] text-white'
                                : 'bg-white text-[#4E4A6E] border border-[#DDD9EE] hover:border-[#8B85C9] hover:text-[#1E1B3A]'
                            }`}
                          >
                            {topic.tabLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Problem Statement */}
                  <div className="px-4 sm:px-6 py-5 border-b border-[#ECE9F6]">
                    <div className="text-xs font-bold text-[#645F85] mb-2">نص السؤال الوزاري</div>
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeTopic.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="text-sm sm:text-base font-medium text-[#1E1B3A] leading-relaxed"
                      >
                        <MathMarkdown content={activeTopic.questionMarkdown} />
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* 3 Interactive Mode Pills */}
                  <div className="px-4 sm:px-6 py-3.5 bg-[#F8F7FC] border-b border-[#E7E3F3]">
                    <div
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                      role="tablist"
                      aria-label="وضع التحليل التفاعلي"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeLensMode === 'trap'}
                        onClick={() => handleModeChange('trap')}
                        className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeLensMode === 'trap'
                            ? 'bg-[#F0B775] text-[#1E1B3A]'
                            : 'bg-white text-[#4E4A6E] border border-[#DDD9EE] hover:border-[#F0B775]'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>كشف الفخ الوزاري</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeLensMode === 'steps'}
                        onClick={() => handleModeChange('steps')}
                        className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeLensMode === 'steps'
                            ? 'bg-[#4D3C82] text-white'
                            : 'bg-white text-[#4E4A6E] border border-[#DDD9EE] hover:border-[#8B85C9]'
                        }`}
                      >
                        <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>تشريح الحل خطوة بخطوة</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeLensMode === 'socratic'}
                        onClick={() => handleModeChange('socratic')}
                        className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeLensMode === 'socratic'
                            ? 'bg-[#1E1B3A] text-white'
                            : 'bg-white text-[#4E4A6E] border border-[#DDD9EE] hover:border-[#8B85C9]'
                        }`}
                      >
                        <Sparkles
                          className={`w-3.5 h-3.5 shrink-0 ${
                            activeLensMode === 'socratic' ? 'text-[#F0B775]' : 'text-[#C28430]'
                          }`}
                        />
                        <span>توجيه المعلم الذكي</span>
                      </button>
                    </div>
                  </div>

                  {/* Dynamic Lens Output Panel */}
                  <div className="px-4 sm:px-6 py-6 min-h-[250px] flex flex-col justify-between">
                    <AnimatePresence mode="wait">
                      {activeLensMode === 'trap' && (
                        <motion.div
                          key={`${activeTopic.id}-trap`}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="space-y-4"
                        >
                          <div className="rounded-xl bg-[#FDF5EA] border border-[#F0B775] p-4 sm:p-5 space-y-3">
                            <div className="flex items-center gap-2 text-[#5B3507] font-cairo font-bold text-sm">
                              <AlertTriangle className="w-4 h-4 text-[#B46914] shrink-0" />
                              <span>{activeTopic.trap.title}</span>
                            </div>
                            <div className="rounded-lg bg-white/85 border border-[#F0B775]/55 px-3 py-2 overflow-x-auto miyar-math-card-box">
                              <MathMarkdown
                                mathOnlyDisplay
                                content={activeTopic.trap.wrongLatex}
                                className="text-[#5B3507] [&_.katex]:text-[#5B3507] [&_.katex-display]:text-[#5B3507]"
                              />
                            </div>
                            <p className="text-sm text-[#4A2D08] leading-relaxed">
                              <MathMarkdown inline content={activeTopic.trap.wrongReason} />
                            </p>
                          </div>

                          <div className="rounded-xl bg-[#F8F7FC] border border-[#DDD9EE] p-4 text-sm text-[#1E1B3A] leading-relaxed">
                            <span className="font-bold text-[#4D3C82]">القاعدة الصحيحة: </span>
                            <MathMarkdown inline content={activeTopic.trap.correctRule} />
                          </div>
                        </motion.div>
                      )}

                      {activeLensMode === 'steps' && (
                        <motion.div
                          key={`${activeTopic.id}-steps`}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="space-y-5"
                        >
                          {/* Step Indicator Header */}
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-bold text-[#4D3C82] tabular-nums">
                              الخطوة {stepIndex + 1} من {activeTopic.steps.length}
                            </span>
                            <div className="flex items-center gap-1.5" aria-label="خطوات الحل">
                              {activeTopic.steps.map((_, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setStepIndex(idx)}
                                  aria-label={`الانتقال إلى الخطوة ${idx + 1}`}
                                  className={`h-2 rounded-full transition-all cursor-pointer ${
                                    idx === stepIndex
                                      ? 'w-7 bg-[#4D3C82]'
                                      : idx < stepIndex
                                      ? 'w-3 bg-[#8B85C9]'
                                      : 'w-3 bg-[#DDD9EE] hover:bg-[#8B85C9]/60'
                                  }`}
                                />
                              ))}
                            </div>
                          </div>

                          {/* Current Step Content */}
                          <AnimatePresence mode="wait">
                            <motion.div
                              key={`${activeTopic.id}-step-${stepIndex}`}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                              className="space-y-3"
                            >
                              <h3 className="font-cairo font-bold text-base text-[#1E1B3A]">
                                {stepIndex + 1}. {currentStep.title}
                              </h3>
                              <div className="rounded-xl bg-[#1E1B3A] text-white px-4 py-4 overflow-x-auto miyar-math-card-box border border-[#322D5B]">
                                <MathMarkdown
                                  mathOnlyDisplay
                                  content={currentStep.mathLatex}
                                  className="text-white [&_.katex]:text-white [&_.katex-display]:text-white"
                                />
                              </div>
                              <p className="text-sm text-[#4E4A6E] leading-relaxed">
                                <MathMarkdown inline content={currentStep.note} />
                              </p>
                            </motion.div>
                          </AnimatePresence>

                          {/* Prev / Next Controls */}
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#ECE9F6]">
                            <button
                              type="button"
                              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                              disabled={stepIndex === 0}
                              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold border border-[#DDD9EE] text-[#1E1B3A] hover:bg-[#F3F1FA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            >
                              <ChevronRight className="w-4 h-4" />
                              <span>الخطوة السابقة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setStepIndex((i) =>
                                  Math.min(activeTopic.steps.length - 1, i + 1)
                                )
                              }
                              disabled={stepIndex === activeTopic.steps.length - 1}
                              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#4D3C82] text-white hover:bg-[#3A2C66] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            >
                              <span>الخطوة التالية</span>
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                          </div>
                        </motion.div>
                      )}

                      {activeLensMode === 'socratic' && (
                        <motion.div
                          key={`${activeTopic.id}-socratic`}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="space-y-4"
                        >
                          <div className="rounded-xl bg-[#F3F1FA] px-4 py-3 text-sm text-[#353057] ms-auto max-w-[92%]">
                            <div className="text-xs font-bold text-[#645F85] mb-1">
                              سؤال الطالب
                            </div>
                            <MathMarkdown inline content={activeTopic.socratic.studentAttempt} />
                          </div>

                          <div className="rounded-xl bg-[#1E1B3A] text-[#F8F7FC] p-4 sm:p-5 space-y-2 me-auto max-w-[96%]">
                            <div className="flex items-center gap-2 text-xs font-bold text-[#F0B775]">
                              <Sparkles className="w-3.5 h-3.5 shrink-0" />
                              <span>توجيه المعلم الذكي (دون كشف الجواب)</span>
                            </div>
                            <p className="text-sm leading-relaxed text-[#ECE9F6] [&_.katex]:text-[#F0B775]">
                              <MathMarkdown inline content={activeTopic.socratic.aiQuestion} />
                            </p>
                          </div>

                          {!showSecondHint ? (
                            <button
                              type="button"
                              onClick={() => setShowSecondHint(true)}
                              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-[#4D3C82] border border-[#8B85C9]/45 hover:bg-[#F3F1FA] transition-colors cursor-pointer"
                            >
                              <span>{activeTopic.socratic.followUpPrompt}</span>
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <motion.div
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                              className="rounded-xl bg-[#FDF5EA] border border-[#F0B775]/80 p-4 text-sm text-[#4A2D08] leading-relaxed"
                            >
                              <span className="font-bold text-[#5B3507]">تلميح ثانٍ: </span>
                              <MathMarkdown inline content={activeTopic.socratic.secondHint} />
                            </motion.div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Role-Isolated Perspective Switcher — Student Lens / Parent Lens */}
        <section
          id="perspectives"
          className="scroll-mt-20 py-16 sm:py-24 border-b border-[#8B85C9]/20 bg-white"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <h2
                  className="font-cairo font-black text-[#1E1B3A] leading-snug"
                  style={{ fontSize: 'clamp(1.75rem, 3vw, 2.5rem)', textWrap: 'balance' }}
                >
                  زاوية واحدة تناسبك
                </h2>
                <p className="text-sm sm:text-base text-[#5E597D] leading-relaxed">
                  مساحة مصمّمة بدقة للطالب في يومياته الدراسية، ومنصة هادئة واضحة لولي الأمر للمتابعة دون تشويش.
                </p>
              </div>

              {/* Clean Segmented Switcher (2 public roles only) */}
              <div
                className="inline-flex items-center p-1 rounded-xl bg-[#F3F1FA] border border-[#E2DDF1] self-start md:self-auto"
                role="tablist"
                aria-label="اختيار زاوية العرض"
              >
                {([
                  { id: 'student', label: 'عدسة الطالب' },
                  { id: 'parent', label: 'عدسة ولي الأمر' },
                ] as const).map((tab) => {
                  const active = perspective === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPerspective(tab.id)}
                      className={`relative min-h-[42px] px-5 py-2 rounded-lg text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active ? 'text-white' : 'text-[#4E4A6E] hover:text-[#1E1B3A]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="perspective-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-[#4D3C82]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait">
              {perspective === 'student' ? (
                <motion.div
                  key="student-lens"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-1 md:grid-cols-12 gap-5"
                >
                  {/* 01. Ministerial Bank (Wide Dark Iris Anchor) */}
                  <div className="md:col-span-7 rounded-2xl bg-[#4D3C82] text-white p-6 sm:p-8 flex flex-col justify-between gap-8 relative overflow-hidden">
                    <svg
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-16 -left-16 w-64 h-64 opacity-20"
                      viewBox="0 0 240 240"
                      fill="none"
                    >
                      <circle cx="120" cy="120" r="95" stroke="#8B85C9" strokeWidth="1" />
                      <path d="M25 120 H215 M120 25 V215" stroke="#8B85C9" strokeWidth="0.9" />
                      <path d="M40 180 Q 120 40 200 110" stroke="#F0B775" strokeWidth="1.5" />
                    </svg>
                    <div className="relative space-y-3 max-w-lg">
                      <div className="text-xs font-bold text-[#F0B775]">
                        01. بنك الوزاريات بالتصنيف الدقيق
                      </div>
                      <h3 className="font-cairo font-black text-xl sm:text-2xl leading-snug">
                        كل سؤال وزاري مربوط بالفصل والموضوع والدور ومستوى الصعوبة
                      </h3>
                      <p className="text-sm text-[#E4E0F5] leading-relaxed">
                        ابحث عن نمط الأسئلة المتكررة في ديموافر أو القطوع أو التكامل، ودرّب نفسك بالترتيب الصحيح قبل الامتحان النهائي.
                      </p>
                    </div>
                    <div className="relative flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#DCD7F0] border-t border-white/15 pt-4">
                      <span>الأدوار الأول والثاني والثالث</span>
                      <span aria-hidden="true">·</span>
                      <span>فرز حسب الفصل والموضوع</span>
                      <span aria-hidden="true">·</span>
                      <span>حلول نموذجية مفصّلة</span>
                    </div>
                  </div>

                  {/* 02. Socratic AI Tutor */}
                  <div className="md:col-span-5 rounded-2xl bg-[#FFFFFF] border border-[#DDD9EE] p-6 sm:p-8 flex flex-col justify-between gap-6">
                    <div className="space-y-3">
                      <div className="inline-flex items-center gap-2 text-xs font-bold text-[#4D3C82]">
                        <Sparkles className="w-4 h-4 text-[#D98E34]" />
                        <span>02. المعلم الذكي السقراطي</span>
                      </div>
                      <h3 className="font-cairo font-black text-xl text-[#1E1B3A] leading-snug">
                        يسألك السؤال الصحيح بدلاً من تلقينك الجواب الجاهز
                      </h3>
                      <p className="text-sm text-[#5E597D] leading-relaxed">
                        عندما تتعثر في خطوة جبرية أو تفاضلية، يكتشف موضع التردد ويعطيك تلميحاً متدرجاً يُرسّخ الفهم في ذاكرتك.
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#FDF5EA] border border-[#F0B775]/65 px-4 py-3 text-xs text-[#4A2D08] leading-relaxed">
                      «تحقق من إشارة المشتقة قبل أن تعوّض القيمة اللحظية»
                    </div>
                  </div>

                  {/* 03. Automatic Mistake Notebook */}
                  <div className="md:col-span-5 rounded-2xl bg-[#F3F1FA] border border-[#E2DDF1] p-6 sm:p-8 flex flex-col justify-between gap-6">
                    <div className="space-y-3">
                      <div className="text-xs font-bold text-[#4D3C82]">
                        03. دفتر الأخطاء التلقائي
                      </div>
                      <h3 className="font-cairo font-black text-xl text-[#1E1B3A] leading-snug">
                        كل خطأ إشارة أو قانون يتحول إلى مراجعة ذكية
                      </h3>
                      <p className="text-sm text-[#5E597D] leading-relaxed">
                        تُحفظ عثراتك تلقائياً وتُصنّف إلى مفاهيمية، جبرية، أو حسابية، حتى لا يتكرر الخطأ نفسه يوم الامتحان.
                      </p>
                    </div>
                    <div className="text-xs text-[#4E4A6E] flex flex-wrap gap-x-3 gap-y-1 border-t border-[#D8D2EC] pt-4">
                      <span>خطأ إشارة</span>
                      <span aria-hidden="true">·</span>
                      <span>اختيار قانون</span>
                      <span aria-hidden="true">·</span>
                      <span>ثابت التكامل</span>
                    </div>
                  </div>

                  {/* 04. Roadmap to 100 */}
                  <div className="md:col-span-7 rounded-2xl bg-white border border-[#DDD9EE] p-6 sm:p-8 space-y-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-2 max-w-md">
                        <div className="text-xs font-bold text-[#4D3C82]">
                          04. خطة الجاهزية للـ 100
                        </div>
                        <h3 className="font-cairo font-black text-xl sm:text-2xl text-[#1E1B3A] leading-snug">
                          خارطة تقدم واضحة عبر فصول المنهج الستة
                        </h3>
                      </div>
                      <span className="text-xs text-[#645F85]">نموذج توضيحي لمؤشر الإتقان</span>
                    </div>

                    <div className="space-y-3.5">
                      {CHAPTER_BLUEPRINT_PREVIEW.map((ch) => (
                        <div key={ch.name} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs sm:text-sm">
                            <span className="font-bold text-[#1E1B3A]">{ch.name}</span>
                            <span className="text-[#5E597D] tabular-nums">
                              {ch.label} · {ch.percent}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#EFEBF7] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                ch.percent >= 80
                                  ? 'bg-[#4D3C82]'
                                  : ch.percent >= 65
                                  ? 'bg-[#8B85C9]'
                                  : 'bg-[#F0B775]'
                              }`}
                              style={{ width: `${ch.percent}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="parent-lens"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch"
                >
                  {/* Narrative Column */}
                  <div className="lg:col-span-5 flex flex-col justify-between gap-8 rounded-2xl bg-[#F8F7FC] border border-[#DDD9EE] p-6 sm:p-8">
                    <div className="space-y-5">
                      <div className="text-xs font-bold text-[#4D3C82]">
                        بوابة ولي الأمر · متابعة هادئة وآمنة
                      </div>
                      <h3 className="font-cairo font-black text-2xl text-[#1E1B3A] leading-snug">
                        اطمئن على التزام ابنك أو ابنتك بالأرقام الواضحة لا بالتخمين
                      </h3>
                      <p className="text-sm text-[#4E4A6E] leading-relaxed">
                        تمنحك البوابة رؤية تنفيذية موثوقة لمستوى الإتقان الفعلي واستمرارية الدراسة طوال العام دون أن تقتحم خصوصية الطالب.
                      </p>

                      <ul className="space-y-3.5 text-sm text-[#1E1B3A] pt-1">
                        <li className="flex items-start gap-3">
                          <ShieldCheck className="w-4 h-4 text-[#4D3C82] shrink-0 mt-1" />
                          <span>
                            ربط آمن وموافقة الطالب عبر رمز دعوة مخصّص{' '}
                            <span
                              dir="ltr"
                              className="inline-block font-mono text-xs font-bold text-[#4D3C82]"
                            >
                              (MYR-••••)
                            </span>
                            .
                          </span>
                        </li>
                        <li className="flex items-start gap-3">
                          <TrendingUp className="w-4 h-4 text-[#4D3C82] shrink-0 mt-1" />
                          <span>قراءة دقيقة لنسب الإتقان وانتظام المذاكرة الأسبوعي.</span>
                        </li>
                        <li className="flex items-start gap-3">
                          <AlertTriangle className="w-4 h-4 text-[#C28430] shrink-0 mt-1" />
                          <span>تنبيهات مبكرة عند تراجع فصل محدد قبل موعد الامتحانات.</span>
                        </li>
                        <li className="flex items-start gap-3">
                          <Printer className="w-4 h-4 text-[#4D3C82] shrink-0 mt-1" />
                          <span>تقارير تقدم مرتّبة وقابلة للطباعة للمراجعة الأسرية.</span>
                        </li>
                      </ul>
                    </div>

                    <Link
                      to="/login/parent"
                      className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#4D3C82] hover:bg-[#3A2C66] text-white px-6 py-3 text-sm font-bold transition-colors whitespace-nowrap shrink-0 self-start"
                    >
                      <span>دخول بوابة ولي الأمر</span>
                      <ArrowLeft className="w-4 h-4" />
                    </Link>
                  </div>

                  {/* Executive Preview Column */}
                  <div className="lg:col-span-7 rounded-2xl bg-white border border-[#DDD9EE] p-6 sm:p-8 flex flex-col justify-between gap-6">
                    <div className="flex items-center justify-between gap-3 border-b border-[#ECE9F6] pb-4">
                      <div>
                        <h4 className="font-cairo font-bold text-base text-[#1E1B3A]">
                          معاينة تقرير المتابعة الأسبوعي
                        </h4>
                        <p className="text-xs text-[#645F85] mt-0.5">
                          بيانات توضيحية لآلية عرض الأداء داخل البوابة
                        </p>
                      </div>
                      <FileCheck2 className="w-5 h-5 text-[#8B85C9] shrink-0" />
                    </div>

                    <div className="grid grid-cols-3 gap-4 border-b border-[#ECE9F6] pb-5">
                      <div>
                        <div className="text-xs text-[#645F85]">انتظام الأسبوع</div>
                        <div className="font-cairo font-black text-xl sm:text-2xl text-[#1E1B3A] tabular-nums mt-1">
                          6 / 7 أيام
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#645F85]">المتوسط الفصلي</div>
                        <div className="font-cairo font-black text-xl sm:text-2xl text-[#4D3C82] tabular-nums mt-1">
                          84%
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#645F85]">تنبيه مبكر</div>
                        <div className="font-cairo font-black text-sm sm:text-base text-[#8A5412] mt-1.5">
                          فصل واحد للمراجعة
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="text-xs font-bold text-[#4E4A6E]">
                        إيقاع الدراسة خلال الأيام الماضية (دقائق)
                      </div>
                      <div className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-28 pt-2">
                        {PARENT_WEEKLY_RHYTHM.map((item) => (
                          <div
                            key={item.day}
                            className="flex flex-col items-center gap-1.5 h-full justify-end"
                          >
                            <span className="text-[11px] font-bold text-[#4E4A6E] tabular-nums">
                              {item.minutes}
                            </span>
                            <div
                              className={`w-full rounded-t-md transition-all ${
                                item.minutes >= 80 ? 'bg-[#4D3C82]' : 'bg-[#8B85C9]/70'
                              }`}
                              style={{ height: `${Math.round((item.minutes / 120) * 100)}%` }}
                            />
                            <span className="text-[11px] text-[#645F85] whitespace-nowrap">
                              {item.day}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#FDF5EA] border border-[#F0B775]/75 p-4 text-xs sm:text-sm text-[#4A2D08] leading-relaxed">
                      <span className="font-bold text-[#5B3507]">تنبيه توضيحي: </span>
                      يحتاج موضوع «المعدلات المرتبطة بالزمن» في الفصل الثالث إلى جلسة تثبيت قصيرة قبل اختبار الوحدة القادم.
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Architectural Closing Band */}
        <section className="relative bg-[#4D3C82] text-white overflow-hidden">
          <div className="h-[2px] w-full bg-[#F0B775]" aria-hidden="true" />
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 w-[440px] h-[440px] opacity-15"
            viewBox="0 0 400 400"
            fill="none"
          >
            <circle cx="200" cy="200" r="170" stroke="#F0B775" strokeWidth="1" />
            <circle cx="200" cy="200" r="105" stroke="#8B85C9" strokeWidth="1" />
            <path d="M 30 200 H 370 M 200 30 V 370" stroke="#8B85C9" strokeWidth="0.9" />
          </svg>

          <div className="relative max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 text-center space-y-6">
            <h2
              className="font-cairo font-black leading-snug text-white"
              style={{ fontSize: 'clamp(1.75rem, 3.2vw, 2.65rem)', textWrap: 'balance' }}
            >
              ابدأ طريقك نحو الفهم الحقيقي والدرجة الكاملة
            </h2>
            <p className="text-sm sm:text-base text-[#E2DCF6] max-w-2xl mx-auto leading-relaxed">
              فعّل كود الاشتراك الخاص بك للوصول الفوري إلى بنك الوزاريات، المختبر التفاعلي، والمعلم الذكي السقراطي.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3.5 pt-2">
              {!isAuthenticated ? (
                <>
                  <Link
                    to="/activate"
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#F0B775] hover:bg-[#e8a85e] text-[#1E1B3A] px-7 py-3 text-base font-black transition-colors whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    <span>فعّل كود اشتراكك</span>
                  </Link>
                  <Link
                    to="/login"
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-transparent hover:bg-white/10 text-white border border-white/35 px-7 py-3 text-base font-bold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>دخول الطالب</span>
                  </Link>
                </>
              ) : (
                <Link
                  to={dashboardPath}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#F0B775] hover:bg-[#e8a85e] text-[#1E1B3A] px-8 py-3 text-base font-black transition-colors whitespace-nowrap shrink-0"
                >
                  <span>الدخول إلى مساحتك</span>
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Minimal Dignified Footer */}
        <footer className="bg-[#F8F7FC] border-t border-[#8B85C9]/20 py-9">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-5 text-xs">
            <div className="flex items-center gap-3">
              <Link to="/" className="shrink-0">
                <BrandMark size="sm" />
              </Link>
              <span className="text-[#8B85C9]" aria-hidden="true">|</span>
              <span className="text-[#5E597D]">منصة رياضيات السادس الإعدادي العلمي</span>
            </div>

            <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-medium text-[#4E4A6E]">
              <Link
                to="/activate"
                className="min-h-[40px] inline-flex items-center hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0"
              >
                تفعيل الاشتراك
              </Link>
              <Link
                to="/login/parent"
                className="min-h-[40px] inline-flex items-center hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0"
              >
                بوابة ولي الأمر
              </Link>
              <Link
                to="/privacy"
                className="min-h-[40px] inline-flex items-center hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0"
              >
                سياسة الخصوصية
              </Link>
              <Link
                to="/login/staff"
                className="min-h-[40px] inline-flex items-center text-[#777294] hover:text-[#4D3C82] transition-colors whitespace-nowrap shrink-0"
              >
                بوابة الكوادر والإدارة
              </Link>
            </nav>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
