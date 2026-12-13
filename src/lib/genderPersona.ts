import { StudentGender } from '../types';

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

export function getStudentPersona(gender?: StudentGender | string, fullName?: string): StudentPersona {
  const normalized: StudentGender = gender === 'female' ? 'female' : 'male';
  const isFemale = normalized === 'female';
  const firstName = extractFirstName(fullName);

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
      heroCardGradient: 'from-[#500724] via-primary-700 to-[#831843]',
      aiCardGradient: 'from-[#3b0726] via-primary-900 to-slate-900',
      shellBgClass: 'bg-[#fffbfc]',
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
    heroCardGradient: 'from-slate-900 via-primary-800 to-primary-900',
    aiCardGradient: 'from-slate-950 via-primary-900 to-indigo-950',
    shellBgClass: 'bg-slate-50',
  };
}
