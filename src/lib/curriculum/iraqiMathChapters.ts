/**
 * Canonical 6 Chapters of Iraqi 6th Preparatory Scientific Mathematics
 * plus shared types for the Course Hero-grade 3-level Curriculum Structurer.
 */

export type EducationalFileTag = 'ملزمة شرح' | 'أسئلة وزارية' | 'ملخص قوانين' | 'إثرائي';

export const EDUCATIONAL_FILE_TAGS: EducationalFileTag[] = [
  'ملزمة شرح',
  'أسئلة وزارية',
  'ملخص قوانين',
  'إثرائي',
];

export interface IraqiMathChapterSeed {
  id: string;
  order: number;
  title: string;
  shortTitle: string;
  subtitle: string;
  accentLabel: string;
}

export const IRAQI_MATH_CHAPTERS: IraqiMathChapterSeed[] = [
  {
    id: 'chapter-1',
    order: 1,
    title: 'الفصل الأول: الأعداد المركبة',
    shortTitle: 'الأعداد المركبة',
    subtitle: 'العمليات الجبرية، مرافق العدد، الصيغة القطبية، مبرهنة ديموافر ونتيجتها',
    accentLabel: '20 - 30 درجة وزارية',
  },
  {
    id: 'chapter-2',
    order: 2,
    title: 'الفصل الثاني: القطوع المخروطية',
    shortTitle: 'القطوع المخروطية',
    subtitle: 'القطع المكافئ، القطع الناقص، القطع الزائد وتطبيقات الربط المشترك',
    accentLabel: '20 - 30 درجة وزارية',
  },
  {
    id: 'chapter-3',
    order: 3,
    title: 'الفصل الثالث: تطبيقات التفاضل',
    shortTitle: 'تطبيقات التفاضل',
    subtitle: 'المعدلات الزمنية، مبرهنتا رول والقيمة المتوسطة، رسم الدوال والنهايات',
    accentLabel: '30 - 40 درجة وزارية',
  },
  {
    id: 'chapter-4',
    order: 4,
    title: 'الفصل الرابع: التكامل',
    shortTitle: 'التكامل',
    subtitle: 'التكامل غير المحدد والمحدد، الدوال المثلثية، اللوغاريتم الطبيعي، المساحات والحجوم',
    accentLabel: '30 - 40 درجة وزارية',
  },
  {
    id: 'chapter-5',
    order: 5,
    title: 'الفصل الخامس: المعادلات التفاضلية',
    shortTitle: 'المعادلات التفاضلية',
    subtitle: 'التحقق من الحل، فصل المتغيرات، المعادلات التفاضلية المتجانسة',
    accentLabel: '10 - 20 درجة وزارية',
  },
  {
    id: 'chapter-6',
    order: 6,
    title: 'الفصل السادس: الهندسة الفضائية',
    shortTitle: 'الهندسة الفضائية',
    subtitle: 'الزاوية الزوجية، المستويات المتعامدة، الإسقاط العمودي والمبرهنات',
    accentLabel: '10 - 20 درجة وزارية',
  },
];

export interface SolvedExampleStep {
  id: string;
  title: string;
  mathLatex: string;
  whyExplanation: string;
}

export interface SolvedExampleCard {
  id: string;
  question: string;
  ministerialYear?: string;
  steps: SolvedExampleStep[];
  commonMistake?: string;
}

export interface FormulaFlashcard {
  id: string;
  front: string;
  backLatex: string;
  example?: string;
}

export interface VideoTimestampItem {
  id: string;
  time: string;
  label: string;
}

export interface VideoWalkthrough {
  url: string;
  title?: string;
  timestamps: VideoTimestampItem[];
}

export interface StructuredCurriculumTopic {
  id: string;
  chapterId: string;
  chapterTitle: string;
  title: string;
  summary: string;
  order: number;
  solvedExamples: SolvedExampleCard[];
  flashcards: FormulaFlashcard[];
  videoWalkthrough: VideoWalkthrough | null;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface AiExtractedTopicDraft {
  title: string;
  summary: string;
  solvedExamples: Omit<SolvedExampleCard, 'id'>[];
  flashcards: Omit<FormulaFlashcard, 'id'>[];
}
