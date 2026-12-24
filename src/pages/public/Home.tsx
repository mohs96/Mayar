import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  AlertCircle,
  BookOpen,
  Check,
  Compass,
  FileText,
  KeyRound,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../../firebase/config';
import { Button, cn } from '../../components/ui/Button';
import { MathMarkdown } from '../../components/ui/MathMarkdown';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { useTranslation } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import heroVisual from '../../assets/images/hero_math_editorial_1797090328263.jpg';
import aiStudioVisual from '../../assets/images/ai_topic_studio_1797090328731.jpg';
import geometryArtVisual from '../../assets/images/curriculum_geometry_art_1797090329457.jpg';

interface CurriculumPreviewTopic {
  id: string;
  chapterLabel: string;
  topicTitle: string;
  summary: string;
  simpleExplanation: string;
  mathExpression: string;
  recipeSteps: string[];
  trapWarning: string;
}

const CURRICULUM_TOPICS_BY_LANG: Record<'ar' | 'en', CurriculumPreviewTopic[]> = {
  ar: [
    {
      id: 'complex',
      chapterLabel: 'الفصل الأول',
      topicTitle: 'نتيجة مبرهنة ديموافر والجذور التربيعية والتكعيبية',
      summary:
        'تحويل العدد المركب إلى الصيغة القطبية أولاً ثم توزيع الأس الكسري لاستخراج جميع الجذور بدقة دون فقدان أي جذر.',
      simpleExplanation:
        'تخيّل العدد المركب نقطة تدور حول المركز بزاوية $\\theta$ وتبعد مسافة $r$. عند أخذ الجذر النوني، فإننا نقسم المسافة $r$ كقوة كسرية، ثم نوزّع الدوران بالتساوي على $n$ مواقع متناظرة بإضافة $2\\pi k$ لكل دورة جديدة.',
      mathExpression:
        'z^{\\frac{1}{n}} = r^{\\frac{1}{n}} \\left[ \\cos\\left(\\frac{\\theta + 2\\pi k}{n}\\right) + i \\sin\\left(\\frac{\\theta + 2\\pi k}{n}\\right) \\right], \\quad k \\in \\{0, 1, \\dots, n-1\\}',
      recipeSteps: [
        'اكتب العدد المركب بالصيغة العادية $a + bi$ وتأكد من الربع الذي تقع فيه الزاوية.',
        'احسب المقياس $r = \\sqrt{a^2 + b^2}$ وسعة العدد الأساسية $\\theta$.',
        'عوّض قيم $k$ من $0$ حتى $n-1$ لتحصل على جميع الجذور المطلوبة.',
      ],
      trapWarning:
        'الخطأ الأكثر تكراراً هو تحديد السعة $\\theta$ في الربع الأول دائماً دون فحص إشارة الجزء الحقيقي والتخيلي معاً.',
    },
    {
      id: 'related-rates',
      chapterLabel: 'الفصل الثالث',
      topicTitle: 'المعدلات المرتبطة بالزمن في التفاضل',
      summary:
        'ربط المتغيرات الهندسية في لحظة زمنية محددة ثم اشتقاق العلاقة ضمنياً بالنسبة إلى الزمن $t$.',
      simpleExplanation:
        'أي شكل يتمدد أو ينكمش بمرور الوقت (مثل خزان يُملأ بالماء أو ظل شخص يتحرك) تتحكم به علاقة هندسية ثابتة. نرسم الشكل أولاً، ونعوض فقط الثوابت الحقيقية، ثم نشتق كل متغير بالنسبة للزمن $\\frac{d}{dt}$.',
      mathExpression:
        'V = \\frac{1}{3} \\pi r^2 h \\implies \\frac{dV}{dt} = \\frac{\\pi}{3} \\left( 2rh\\frac{dr}{dt} + r^2\\frac{dh}{dt} \\right)',
      recipeSteps: [
        'ارسم شكلاً توضيحياً وحدد الثوابت والمتغيرات التي تتغير مع الزمن.',
        'اكتب العلاقة الرئيسية (فيثاغورس، تشابه المثلثات، أو الحجم) وقلّل عدد المتغيرات.',
        'اشتق بالنسبة للزمن $t$، وبعد الاشتقاق فقط عوّض القيم اللحظية.',
      ],
      trapWarning:
        'تعويض القيم المتغيرة اللحظية قبل الاشتقاق يجعل مشتقتها صفراً ويفسد المعادلة الزمنية بأكملها.',
    },
    {
      id: 'integration',
      chapterLabel: 'الفصل الرابع',
      topicTitle: 'التكامل المحدد وحساب المساحة بين المنحنيات',
      summary:
        'تحديد نقاط التقاطع التي تجزئ الفترة وحساب القيمة المطلقة للتكامل على كل فترة جزئية.',
      simpleExplanation:
        'التكامل المحدد يقيس المساحة الصافية بين الدالة ومحور السينات؛ إذا نزلت الدالة تحت المحور تصبح النتيجة سالبة، لذا نبحث عن جذور الدالة داخل الفترة لنفصل الأجزاء السالبة عن الموجبة ونجمع القيم المطلقة.',
      mathExpression:
        'A = \\left| \\int_{a}^{c} f(x)\\,dx \\right| + \\left| \\int_{c}^{b} f(x)\\,dx \\right|, \\quad f(c) = 0',
      recipeSteps: [
        'نجعل $f(x) = 0$ أو $f(x) - g(x) = 0$ لإيجاد نقاط التقاطع.',
        'نختبر انتماء نقاط التقاطع إلى داخل الفترة المفتوحة $(a, b)$ لتجزئتها.',
        'نحسب كل تكامل على حدة ونأخذ القيمة المطلقة قبل الجمع النهائي.',
      ],
      trapWarning:
        'نسيان تجزئة الفترة عند نقطة تقع داخل $(a, b)$ يؤدي إلى إلغاء المساحة السالبة للمساحة الموجبة جزئياً أو كلياً.',
    },
  ],
  en: [
    {
      id: 'complex',
      chapterLabel: 'Chapter 1',
      topicTitle: "De Moivre's Theorem & Complex Roots",
      summary:
        'Convert the complex number to polar form first, then apply the fractional exponent to extract every root accurately.',
      simpleExplanation:
        'Picture a complex number as a point at distance $r$ from the origin rotated by angle $\\theta$. Taking the $n$-th root raises $r$ to $1/n$ and distributes the rotation evenly across $n$ symmetric positions by adding $2\\pi k$ for each turn.',
      mathExpression:
        'z^{\\frac{1}{n}} = r^{\\frac{1}{n}} \\left[ \\cos\\left(\\frac{\\theta + 2\\pi k}{n}\\right) + i \\sin\\left(\\frac{\\theta + 2\\pi k}{n}\\right) \\right], \\quad k \\in \\{0, 1, \\dots, n-1\\}',
      recipeSteps: [
        'Write the complex number in standard form $a + bi$ and verify its quadrant.',
        'Compute the modulus $r = \\sqrt{a^2 + b^2}$ and principal argument $\\theta$.',
        'Substitute $k = 0, 1, \\dots, n-1$ to obtain all $n$ distinct roots.',
      ],
      trapWarning:
        'The most frequent mistake is assuming $\\theta$ lies in Quadrant I without checking the signs of both the real and imaginary parts.',
    },
    {
      id: 'related-rates',
      chapterLabel: 'Chapter 3',
      topicTitle: 'Related Rates in Differentiation',
      summary:
        'Connect geometric variables at a given instant, then differentiate the governing equation implicitly with respect to time $t$.',
      simpleExplanation:
        'Any shape that expands or shrinks over time (like a filling tank or a moving shadow) obeys a fixed geometric relation. Sketch the shape first, plug in only true constants, then differentiate every variable with respect to $\\frac{d}{dt}$.',
      mathExpression:
        'V = \\frac{1}{3} \\pi r^2 h \\implies \\frac{dV}{dt} = \\frac{\\pi}{3} \\left( 2rh\\frac{dr}{dt} + r^2\\frac{dh}{dt} \\right)',
      recipeSteps: [
        'Sketch a diagram and separate true constants from time-varying quantities.',
        'Write the primary relation (Pythagoras, similar triangles, or volume) and reduce variables.',
        'Differentiate with respect to $t$, and only afterwards substitute instantaneous values.',
      ],
      trapWarning:
        'Substituting instantaneous changing values before differentiating turns their derivatives into zero and breaks the entire equation.',
    },
    {
      id: 'integration',
      chapterLabel: 'Chapter 4',
      topicTitle: 'Definite Integrals & Area Between Curves',
      summary:
        'Find intersection points that partition the interval and sum the absolute values of the integral over each sub-interval.',
      simpleExplanation:
        'A definite integral measures signed area between a curve and the $x$-axis. Whenever the curve drops below the axis, its contribution is negative—so we find interior roots to split positive and negative regions before summing absolute values.',
      mathExpression:
        'A = \\left| \\int_{a}^{c} f(x)\\,dx \\right| + \\left| \\int_{c}^{b} f(x)\\,dx \\right|, \\quad f(c) = 0',
      recipeSteps: [
        'Solve $f(x) = 0$ or $f(x) - g(x) = 0$ to find intersection points.',
        'Check which roots lie strictly inside the open interval $(a, b)$ to partition it.',
        'Evaluate each sub-integral separately and take absolute values before adding.',
      ],
      trapWarning:
        'Forgetting to split the interval at an interior root causes negative area to cancel out positive area partially or completely.',
    },
  ],
};

export function Home() {
  const { user, isAuthenticated } = useAuthStore();
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [googleError, setGoogleError] = useState('');

  const topics = CURRICULUM_TOPICS_BY_LANG[language];
  const [activeTopicId, setActiveTopicId] = useState<string>(topics[0].id);
  const [activePreviewMode, setActivePreviewMode] = useState<'simple' | 'math' | 'trap'>('simple');

  const activeTopic = topics.find((item) => item.id === activeTopicId) || topics[0];

  const dashboardPath =
    user?.role === 'student'
      ? '/student'
      : user?.role === 'parent'
      ? '/parent'
      : user?.role === 'supervisor'
      ? '/supervisor'
      : '/admin';

  const handleQuickGoogleSignIn = async () => {
    setGoogleError('');
    setSigningInGoogle(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      navigate('/login');
    } catch (err: any) {
      if (
        err?.code === 'auth/popup-closed-by-user' ||
        err?.code === 'auth/cancelled-popup-request'
      ) {
        setGoogleError(t('home.googleCancelled'));
      } else if (err?.code === 'auth/popup-blocked') {
        setGoogleError(t('home.googleBlocked'));
      } else {
        setGoogleError(t('home.googleFailed'));
      }
      setSigningInGoogle(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#0B1120] font-tajawal selection:bg-[#C59B3B]/25 overflow-x-hidden">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-50 bg-[#FAF9F6]/92 backdrop-blur-md border-b border-stone-200/90 pt-safe">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-3 sm:gap-8">
          <Link to="/" className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-[#0B1120] border border-[#C59B3B]/50 flex items-center justify-center text-[#E8C872] font-cairo font-black text-base">
              {t('common.brandMonogram')}
            </div>
            <span className="text-lg sm:text-xl font-black font-cairo tracking-tight text-[#0B1120] whitespace-nowrap shrink-0">
              {t('common.brandName')}
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-bold text-stone-600">
            <a href="#curriculum" className="hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.navCurriculum')}
            </a>
            <a href="#student-experience" className="hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.navExperience')}
            </a>
            <a href="#practice-diagnostics" className="hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.navDiagnostics')}
            </a>
            <a href="#onboarding" className="hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.navOnboarding')}
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LanguageSwitcher />
            {!isAuthenticated ? (
              <>
                <Link
                  to="/login"
                  className="min-h-[44px] inline-flex items-center text-sm font-bold text-stone-700 hover:text-[#0B1120] px-2.5 py-2 transition-colors whitespace-nowrap shrink-0"
                >
                  {t('home.navLogin')}
                </Link>
                <Link to="/activate">
                  <Button className="min-h-[44px] h-11 bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] border border-[#0B1120] rounded-lg px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0">
                    {t('home.navActivate')}
                  </Button>
                </Link>
              </>
            ) : (
              <Link to={dashboardPath} className="flex items-center gap-2.5 shrink-0">
                {user?.photoURL && (
                  <img
                    src={user.photoURL}
                    alt={user.fullName}
                    className="w-9 h-9 rounded-lg border border-stone-300 object-cover"
                    referrerPolicy="no-referrer"
                  />
                )}
                <Button className="min-h-[44px] h-11 bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] rounded-lg px-4 py-2 text-sm font-bold whitespace-nowrap shrink-0">
                  {t('home.navDashboard')}
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Split Editorial Hero */}
      <section className="border-b border-stone-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-7">
              <div className="border-b border-stone-300 pb-3 text-xs font-bold text-[#8E6B1E] tracking-wide">
                {t('home.heroEyebrow')}
              </div>

              <h1
                className="text-3xl sm:text-5xl lg:text-[3.25rem] font-black font-cairo text-[#0B1120] leading-[1.2]"
                style={{ textWrap: 'balance' }}
              >
                {t('home.heroHeadline')}
              </h1>

              <p className="text-base sm:text-lg text-stone-600 leading-relaxed max-w-xl">
                {t('home.heroDescription')}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-1">
                {!isAuthenticated ? (
                  <>
                    <Link to="/activate" className="w-full sm:w-auto">
                      <Button
                        size="lg"
                        className="w-full sm:w-auto bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] rounded-lg px-6 py-3.5 text-base font-bold gap-2.5 whitespace-nowrap shrink-0"
                      >
                        <KeyRound className="w-4 h-4 text-[#E8C872]" />
                        {t('home.heroActivateCta')}
                        <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
                      </Button>
                    </Link>

                    <Button
                      size="lg"
                      variant="outline"
                      onClick={handleQuickGoogleSignIn}
                      disabled={signingInGoogle}
                      className="w-full sm:w-auto rounded-lg border-stone-300 bg-white hover:bg-stone-50 text-[#0B1120] px-5 py-3.5 text-base font-bold gap-2.5 whitespace-nowrap shrink-0"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                        />
                      </svg>
                      <span>{signingInGoogle ? t('home.heroGoogleLoading') : t('home.heroGoogleCta')}</span>
                    </Button>
                  </>
                ) : (
                  <Link to={dashboardPath} className="w-full sm:w-auto">
                    <Button
                      size="lg"
                      className="w-full sm:w-auto bg-[#0B1120] hover:bg-slate-800 text-[#FAF9F6] rounded-lg px-7 py-3.5 text-base font-bold gap-2.5 whitespace-nowrap shrink-0"
                    >
                      {t('home.heroDashboardCta')}
                      <ArrowLeft className="w-4 h-4 text-[#E8C872] ltr:rotate-180" />
                    </Button>
                  </Link>
                )}
              </div>

              {googleError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{googleError}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-4 pt-5 border-t border-stone-200 text-xs">
                <div>
                  <div className="font-black font-cairo text-[#0B1120] text-sm">{t('home.pillar1Title')}</div>
                  <div className="text-stone-500 mt-0.5">{t('home.pillar1Sub')}</div>
                </div>
                <div>
                  <div className="font-black font-cairo text-[#0B1120] text-sm">{t('home.pillar2Title')}</div>
                  <div className="text-stone-500 mt-0.5">{t('home.pillar2Sub')}</div>
                </div>
                <div>
                  <div className="font-black font-cairo text-[#0B1120] text-sm">{t('home.pillar3Title')}</div>
                  <div className="text-stone-500 mt-0.5">{t('home.pillar3Sub')}</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-stone-300 bg-[#0B1120] shadow-xl">
                <img
                  src={heroVisual}
                  alt={t('home.heroVisualAlt')}
                  className="w-full aspect-16/10 object-cover"
                  referrerPolicy="no-referrer"
                />
                <div className="px-5 py-3.5 bg-[#0B1120] border-t border-slate-800 flex items-center justify-between text-xs text-stone-300">
                  <span className="font-bold text-[#E8C872]">{t('home.heroVisualBrand')}</span>
                  <span>{t('home.heroVisualGrade')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Topic-by-Topic Curriculum Workbench */}
      <section id="curriculum" className="py-16 lg:py-24 border-b border-stone-200/80 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-bold text-[#8E6B1E] tracking-wide">
              {t('home.workbenchEyebrow')}
            </div>
            <h2 className="text-2xl sm:text-4xl font-black font-cairo text-[#0B1120]">
              {t('home.workbenchTitle')}
            </h2>
            <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
              {t('home.workbenchDesc')}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Topic Selector Column */}
            <div className="lg:col-span-4 space-y-2.5">
              {topics.map((item) => {
                const selected = item.id === activeTopic.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTopicId(item.id)}
                    className={cn(
                      'w-full text-start p-4 rounded-xl border transition-all space-y-1.5',
                      selected
                        ? 'bg-[#0B1120] text-[#FAF9F6] border-[#0B1120]'
                        : 'bg-white text-[#0B1120] border-stone-200 hover:border-stone-400'
                    )}
                  >
                    <div
                      className={cn(
                        'text-[11px] font-bold',
                        selected ? 'text-[#E8C872]' : 'text-[#8E6B1E]'
                      )}
                    >
                      {item.chapterLabel}
                    </div>
                    <div className="text-sm font-black font-cairo leading-snug">
                      {item.topicTitle}
                    </div>
                    <div
                      className={cn(
                        'text-xs leading-relaxed line-clamp-2',
                        selected ? 'text-stone-300' : 'text-stone-500'
                      )}
                    >
                      {item.summary}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Interactive Math Explanation Panel */}
            <div className="lg:col-span-8 bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
              <div className="p-5 sm:p-6 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 bg-stone-50/70">
                <div>
                  <div className="text-xs font-bold text-[#8E6B1E]">{activeTopic.chapterLabel}</div>
                  <h3 className="text-lg sm:text-xl font-black font-cairo text-[#0B1120] mt-0.5">
                    {activeTopic.topicTitle}
                  </h3>
                </div>

                <div className="flex items-center gap-1 bg-stone-200/70 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setActivePreviewMode('simple')}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0',
                      activePreviewMode === 'simple'
                        ? 'bg-[#0B1120] text-[#FAF9F6]'
                        : 'text-stone-700 hover:text-[#0B1120]'
                    )}
                  >
                    {t('home.tabSimple')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePreviewMode('math')}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0',
                      activePreviewMode === 'math'
                        ? 'bg-[#0B1120] text-[#FAF9F6]'
                        : 'text-stone-700 hover:text-[#0B1120]'
                    )}
                  >
                    {t('home.tabMath')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePreviewMode('trap')}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0',
                      activePreviewMode === 'trap'
                        ? 'bg-[#0B1120] text-[#FAF9F6]'
                        : 'text-stone-700 hover:text-[#0B1120]'
                    )}
                  >
                    {t('home.tabTrap')}
                  </button>
                </div>
              </div>

              <div className="p-6 sm:p-8 space-y-6">
                {activePreviewMode === 'simple' && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#8E6B1E]">
                      <Compass className="w-4 h-4" />
                      {t('home.simpleHeader')}
                    </div>
                    <div className="text-sm sm:text-base text-stone-800 leading-relaxed bg-[#FAF9F6] border border-stone-200 rounded-xl p-5">
                      <MathMarkdown content={activeTopic.simpleExplanation} />
                    </div>
                  </div>
                )}

                {activePreviewMode === 'math' && (
                  <div className="space-y-5">
                    <div className="bg-[#0B1120] text-[#FAF9F6] rounded-xl p-5 overflow-x-auto border border-slate-800">
                      <MathMarkdown
                        mathOnlyDisplay
                        content={activeTopic.mathExpression}
                        className="text-white"
                      />
                    </div>
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-stone-700">
                        {t('home.mathStepsHeader')}
                      </div>
                      <div className="space-y-2">
                        {activeTopic.recipeSteps.map((step, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-3 p-3 rounded-xl bg-[#FAF9F6] border border-stone-200 text-xs sm:text-sm text-stone-800"
                          >
                            <span className="w-6 h-6 rounded-md bg-[#0B1120] text-[#E8C872] font-mono font-bold text-xs flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <MathMarkdown inline content={step} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {activePreviewMode === 'trap' && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-800">
                      <ShieldAlert className="w-4 h-4" />
                      {t('home.trapHeader')}
                    </div>
                    <div className="p-5 rounded-xl bg-rose-50/70 border border-rose-200 text-sm sm:text-base text-rose-950 leading-relaxed">
                      <MathMarkdown content={activeTopic.trapWarning} />
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3 text-xs text-stone-500">
                  <span>{t('home.workbenchFooterNote')}</span>
                  <Link
                    to="/activate"
                    className="font-bold text-[#0B1120] hover:text-[#8E6B1E] inline-flex items-center gap-1"
                  >
                    {t('home.workbenchFooterCta')}
                    <ArrowLeft className="w-3.5 h-3.5 ltr:rotate-180" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Student-Only 2-Pillar Experience Showcase */}
      <section id="student-experience" className="py-16 lg:py-24 bg-white border-b border-stone-200/80 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-stone-200 bg-stone-100">
                <img
                  src={aiStudioVisual}
                  alt={t('home.exp1VisualAlt')}
                  className="w-full aspect-4/3 object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
            <div className="lg:col-span-6 space-y-5">
              <div className="text-xs font-bold text-[#8E6B1E]">
                {t('home.exp1Eyebrow')}
              </div>
              <h2 className="text-2xl sm:text-3xl font-black font-cairo text-[#0B1120]">
                {t('home.exp1Title')}
              </h2>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                {t('home.exp1Desc')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs font-bold text-[#0B1120]">
                <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FAF9F6] border border-stone-200">
                  <BookOpen className="w-4 h-4 text-[#8E6B1E] shrink-0" />
                  {t('home.exp1Bullet1')}
                </div>
                <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FAF9F6] border border-stone-200">
                  <FileText className="w-4 h-4 text-[#8E6B1E] shrink-0" />
                  {t('home.exp1Bullet2')}
                </div>
                <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FAF9F6] border border-stone-200">
                  <Layers className="w-4 h-4 text-[#8E6B1E] shrink-0" />
                  {t('home.exp1Bullet3')}
                </div>
                <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FAF9F6] border border-stone-200">
                  <Check className="w-4 h-4 text-[#8E6B1E] shrink-0" />
                  {t('home.exp1Bullet4')}
                </div>
              </div>
            </div>
          </div>

          <div id="practice-diagnostics" className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center scroll-mt-24">
            <div className="lg:col-span-6 lg:order-2">
              <div className="rounded-2xl overflow-hidden border border-stone-200 bg-[#0B1120]">
                <img
                  src={geometryArtVisual}
                  alt={t('home.exp2VisualAlt')}
                  className="w-full aspect-4/3 object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
            <div className="lg:col-span-6 lg:order-1 space-y-5">
              <div className="text-xs font-bold text-[#8E6B1E]">
                {t('home.exp2Eyebrow')}
              </div>
              <h2 className="text-2xl sm:text-3xl font-black font-cairo text-[#0B1120]">
                {t('home.exp2Title')}
              </h2>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                {t('home.exp2Desc')}
              </p>
              <div className="space-y-2.5 text-sm text-stone-700 pt-1">
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#8E6B1E] shrink-0 mt-1" />
                  <span>{t('home.exp2Bullet1')}</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#8E6B1E] shrink-0 mt-1" />
                  <span>{t('home.exp2Bullet2')}</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#8E6B1E] shrink-0 mt-1" />
                  <span>{t('home.exp2Bullet3')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Onboarding Band */}
      <section id="onboarding" className="bg-[#0B1120] text-[#FAF9F6] py-16 lg:py-20 scroll-mt-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2 className="text-2xl sm:text-4xl font-black font-cairo leading-snug">
            {t('home.onboardingTitle')}
          </h2>
          <p className="text-stone-300 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed">
            {t('home.onboardingDesc')}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
            <Link to="/activate" className="w-full sm:w-auto">
              <Button
                size="lg"
                className="w-full sm:w-auto bg-[#E8C872] hover:bg-[#d9b65c] text-[#0B1120] font-black rounded-lg px-8 py-3.5 text-base gap-2 whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-4 h-4" />
                {t('home.onboardingActivateBtn')}
              </Button>
            </Link>
            <Link to="/login" className="w-full sm:w-auto">
              <Button
                size="lg"
                variant="outline"
                className="w-full sm:w-auto border-slate-700 bg-transparent text-[#FAF9F6] hover:bg-slate-800 rounded-lg px-7 py-3.5 text-base font-bold whitespace-nowrap shrink-0"
              >
                {t('home.onboardingLoginBtn')}
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Clean Minimal Footer */}
      <footer className="bg-[#FAF9F6] border-t border-stone-200 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500">
          <div className="font-bold text-[#0B1120]">
            {t('home.footerBrand')}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6 font-medium">
            <Link to="/activate" className="min-h-[44px] inline-flex items-center hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.navActivate')}
            </Link>
            <Link to="/login" className="min-h-[44px] inline-flex items-center hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('auth.login')}
            </Link>
            <Link to="/privacy" className="min-h-[44px] inline-flex items-center hover:text-[#0B1120] transition-colors whitespace-nowrap shrink-0">
              {t('home.footerPrivacy')}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
