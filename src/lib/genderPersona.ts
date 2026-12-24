import { StudentGender } from '../types';
import type { AppLanguage } from '../store/languageStore';

export interface StudentPersona {
  gender: StudentGender;
  isFemale: boolean;
  roleLabel: string;
  welcomeHeadline: string;
  welcomeSubline: string;
  streakMotivation: string;
  masteryTitle: string;
  masteryEmptyNote: string;
  masterySummary: (count: number, pct: number) => string;
  masteryProgressLink: string;
  weaknessEmpty: string;
  weaknessHasItems: (count: number) => string;
  resumePrompt: string;
  resumeFallbackTitle: string;
  resumeFallbackSub: string;
  aiCoachQuestion: string;
  aiCoachDesc: string;
  aiCoachFallback: string;
  aiStudioWelcome: string;
  aiStudioSubtitle: string;
  textbookIntro: string;
  textbookPageStatus: (page: number, total?: number) => string;
  curriculumTitle: string;
  curriculumSubtitle: string;
  examsSubtitle: string;
  profileSubtitle: string;
  heroCardGradient: string;
  aiCardGradient: string;
  shellBgClass: string;
}

function extractFirstName(fullName?: string): string {
  const clean = String(fullName || '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0] || '';
}

export function getStudentPersona(
  gender?: StudentGender | string,
  fullName?: string,
  language: AppLanguage = 'ar',
): StudentPersona {
  const normalized: StudentGender = gender === 'female' ? 'female' : 'male';
  const isFemale = normalized === 'female';
  const firstName = extractFirstName(fullName);

  const heroCardGradient = isFemale
    ? 'from-[#500724] via-[#831843] to-[#9d174d]'
    : 'from-slate-900 via-[#1e3a8a] to-[#1e40af]';
  const aiCardGradient = isFemale
    ? 'from-[#3b0726] via-[#500724] to-slate-900'
    : 'from-slate-950 via-slate-900 to-[#1e3a8a]';
  const shellBgClass = isFemale ? 'bg-[#fcfafb]' : 'bg-surface-canvas';

  if (language === 'en') {
    return {
      gender: normalized,
      isFemale,
      roleLabel: 'Student — 6th Scientific',
      welcomeHeadline: firstName ? `Welcome back, ${firstName}` : 'Welcome back',
      welcomeSubline: isFemale
        ? 'Ready to shine in 6th Scientific Math today? Step by step toward a full score.'
        : 'Ready to tackle 6th Scientific Math today? Stay focused and aim for a full score.',
      streakMotivation: 'Keep up your daily study streak!',
      masteryTitle: 'Your Current Mastery',
      masteryEmptyNote: 'Start practicing and taking quizzes to measure your mastery across topics.',
      masterySummary: (count, pct) =>
        `Your average mastery across ${count} curriculum ${count === 1 ? 'topic' : 'topics'} is ${pct}%.`,
      masteryProgressLink: 'View curriculum map & mastery rates',
      weaknessEmpty: 'Great work! You have no unresolved mistakes right now.',
      weaknessHasItems: (count) =>
        `You have ${count} recorded ${count === 1 ? 'mistake' : 'mistakes'} to review and retry in your notebook.`,
      resumePrompt: 'Continue where you left off:',
      resumeFallbackTitle: 'Browse the curriculum to pick your first lesson',
      resumeFallbackSub: 'Your structured lessons are ready to explore',
      aiCoachQuestion: 'AI Tutor Pick: What should you study next?',
      aiCoachDesc:
        'Miyar analyzes your answers and mistakes to pinpoint the highest-impact step for your ministerial score.',
      aiCoachFallback:
        'Start adaptive practice or choose a lesson to build a study plan tailored to your level.',
      aiStudioWelcome: firstName
        ? `Welcome to Miyar AI Studio, ${firstName}`
        : 'Welcome to Miyar AI Studio',
      aiStudioSubtitle:
        'Your smart tutor for the Iraqi curriculum — connected to your textbooks, ministerial questions, and mistake log.',
      textbookIntro: 'Study curriculum chapters and concepts with highlights and your AI helper',
      textbookPageStatus: (page, total) =>
        total ? `You are on page ${page} of ${total}` : `You are on page ${page}`,
      curriculumTitle: 'Your Curriculum',
      curriculumSubtitle: 'Follow your lessons consistently to reach a full score.',
      examsSubtitle:
        'Test your level and gauge ministerial readiness with digital and hybrid exams.',
      profileSubtitle:
        'Manage your saved personal details and control parent-link permissions',
      heroCardGradient,
      aiCardGradient,
      shellBgClass,
    };
  }

  if (isFemale) {
    return {
      gender: 'female',
      isFemale: true,
      roleLabel: 'طالبة — السادس العلمي',
      welcomeHeadline: firstName ? `أهلاً بكِ يا متفوقة، ${firstName}` : 'أهلاً بكِ يا متفوقة',
      welcomeSubline: 'مستعدة لتألقكِ في رياضيات السادس العلمي اليوم؟ خطوة بخطوة نحو العلامة الكاملة.',
      streakMotivation: 'واصلي تألقكِ والتزامكِ اليومي!',
      masteryTitle: 'مستوى إتقانكِ الحالي',
      masteryEmptyNote: 'ابدئي التدريب والاختبارات لقياس نسبة إتقانكِ في موضوعات المنهج.',
      masterySummary: (count, pct) =>
        `متوسط إتقانكِ الفعلي عبر ${count} موضوعاً في المنهج هو ${pct}%.`,
      masteryProgressLink: 'استعراض خريطة المنهج ونسب إتقانكِ',
      weaknessEmpty: 'رائع جداً! سجلكِ خالٍ من الأخطاء المعلقة حالياً.',
      weaknessHasItems: (count) =>
        `لديكِ ${count} أخطاء مسجلة تحتاج مراجعتكِ وإعادة حلها في دفتركِ.`,
      resumePrompt: 'أكملي من حيث توقفتِ:',
      resumeFallbackTitle: 'تصفحي المنهج الدراسي لاختيار أول درس',
      resumeFallbackSub: 'المحتوى المنهجي جاهز لتألقكِ واستكشافكِ',
      aiCoachQuestion: 'توصية المعلم الذكي: ماذا تدرسين الآن؟',
      aiCoachDesc:
        'يحلّل نظام مِعيار إجاباتكِ وأخطاءكِ لاختيار الخطوة الأهم لرفع درجتكِ الوزارية.',
      aiCoachFallback:
        'ابدئي بالتدريب التكيفي أو اختاري درساً من المنهج لبناء خطة دراسية تناسب مستواكِ.',
      aiStudioWelcome: 'أهلاً بكِ يا متفوقة في استوديو مُعلّم مِعيار',
      aiStudioSubtitle:
        'معلّمكِ الذكي لمناهج العراق؛ مرتبط بكتبكِ الرقمية، الأسئلة الوزارية، وسجل أخطائكِ الدراسي.',
      textbookIntro: 'ابدئي دراسة فصول ومفاهيم المنهج مع التظليل والمساعد الذكي',
      textbookPageStatus: (page, total) =>
        total ? `أنتِ الآن في الصفحة ${page} من أصل ${total} صفحة` : `أنتِ الآن في الصفحة ${page}`,
      curriculumTitle: 'منهجكِ الدراسي',
      curriculumSubtitle: 'تابعي دروسكِ بانتظام لتصلي إلى الدرجة الكاملة.',
      examsSubtitle:
        'اختبري مستواكِ وقيّمي جاهزيتكِ للوزاري عبر اختبارات إلكترونية وهجينة شاملة.',
      profileSubtitle:
        'إدارة بياناتكِ الشخصية المحفوظة والتحكم الكامل بصلاحيات ارتباط ولي الأمر',
      heroCardGradient: 'from-[#500724] via-[#831843] to-[#9d174d]',
      aiCardGradient: 'from-[#3b0726] via-[#500724] to-slate-900',
      shellBgClass: 'bg-[#fcfafb]',
    };
  }

  return {
    gender: 'male',
    isFemale: false,
    roleLabel: 'طالب — السادس العلمي',
    welcomeHeadline: firstName ? `أهلاً بك يا بطل، ${firstName}` : 'أهلاً بك يا بطل',
    welcomeSubline: 'جاهز لتحدي رياضيات السادس العلمي اليوم؟ ركّز على هدفك وحقّق العلامة الكاملة.',
    streakMotivation: 'استمر في التزامك اليومي يا بطل!',
    masteryTitle: 'مستوى إتقانك الحالي',
    masteryEmptyNote: 'ابدأ التدريب والاختبارات لقياس نسبة إتقانك في موضوعات المنهج.',
    masterySummary: (count, pct) =>
      `متوسط إتقانك الفعلي عبر ${count} موضوعاً في المنهج هو ${pct}%.`,
    masteryProgressLink: 'استعراض خريطة المنهج ونسب إتقانك',
    weaknessEmpty: 'ممتاز! سجلك نظيف من الأخطاء المعلقة حالياً.',
    weaknessHasItems: (count) =>
      `لديك ${count} أخطاء مسجلة تحتاج مراجعتك وإعادة حلها في دفترك.`,
    resumePrompt: 'ابدأ من حيث توقفت:',
    resumeFallbackTitle: 'تصفح المنهج الدراسي لاختيار أول درس',
    resumeFallbackSub: 'المحتوى المنهجي جاهز للاستكشاف',
    aiCoachQuestion: 'توصية المعلم الذكي: ماذا تدرس الآن؟',
    aiCoachDesc:
      'يحلّل نظام مِعيار إجاباتك وأخطاءك لاختيار الخطوة الأهم لرفع درجتك الوزارية.',
    aiCoachFallback:
      'ابدأ بالتدريب التكيفي أو اختر درساً من المنهج لبناء خطة دراسية تناسب مستواك.',
    aiStudioWelcome: 'أهلاً بك يا بطل في استوديو مُعلّم مِعيار',
    aiStudioSubtitle:
      'معلّمك الذكي لمناهج العراق؛ مرتبط بكتبك الرقمية، الأسئلة الوزارية، وسجل أخطائك الدراسي.',
    textbookIntro: 'ابدأ دراسة فصول ومفاهيم المنهج مع التظليل والمساعد الذكي',
    textbookPageStatus: (page, total) =>
      total ? `أنت الآن في الصفحة ${page} من أصل ${total} صفحة` : `أنت الآن في الصفحة ${page}`,
    curriculumTitle: 'منهجك الدراسي',
    curriculumSubtitle: 'تابع دروسك بانتظام لتصل إلى الدرجة الكاملة.',
    examsSubtitle:
      'اختبر مستواك وقيّم جاهزيتك للوزاري عبر اختبارات إلكترونية وهجينة شاملة.',
    profileSubtitle:
      'إدارة بياناتك الشخصية المحفوظة والتحكم الكامل بصلاحيات ارتباط ولي الأمر',
    heroCardGradient: 'from-slate-900 via-[#1e3a8a] to-[#1e40af]',
    aiCardGradient: 'from-slate-950 via-slate-900 to-[#1e3a8a]',
    shellBgClass: 'bg-surface-canvas',
  };
}
