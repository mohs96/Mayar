import { Lesson, TextbookPage } from '../../types';
import { translate, type AppLanguage } from '../../i18n';

export type ExplanationLevel = 'quick' | 'simplified' | 'detailed' | 'advanced';

export type LessonTabId =
  | 'all'
  | 'explanation'
  | 'summary'
  | 'examples'
  | 'flashcards'
  | 'ministerial'
  | 'quiz';

export type LessonSectionId =
  | 'explanation'
  | 'beforeYouStart'
  | 'coreConcept'
  | 'summary'
  | 'formulas'
  | 'commonMistakes'
  | 'textbook'
  | 'workedExample'
  | 'extraExamples'
  | 'flashcards'
  | 'ministerial'
  | 'tryYourself'
  | 'miniQuiz';

export type ReadingFontSize = 'normal' | 'large' | 'xlarge';
export type ReadingTone = 'default' | 'warm';

export interface LessonTabDefinition {
  id: LessonTabId;
  label: string;
  labelKey: string;
  activeClassName: string;
  sections: ReadonlyArray<LessonSectionId>;
}

const ALL_SECTIONS: ReadonlyArray<LessonSectionId> = [
  'textbook',
  'explanation',
  'beforeYouStart',
  'coreConcept',
  'summary',
  'formulas',
  'workedExample',
  'extraExamples',
  'commonMistakes',
  'ministerial',
  'flashcards',
  'tryYourself',
  'miniQuiz',
];

/**
 * Centralized tab-to-section map so tab filtering logic lives in one source of truth.
 * Every stage (A-J) and resource maps deterministically without accidental leakage.
 */
export const LESSON_TABS: ReadonlyArray<LessonTabDefinition> = [
  {
    id: 'all',
    label: 'كل المحتوى',
    labelKey: 'lessonView.tabs.all',
    activeClassName: 'bg-slate-900 text-white shadow-xs',
    sections: ALL_SECTIONS,
  },
  {
    id: 'explanation',
    label: 'الشرح',
    labelKey: 'lessonView.tabs.explanation',
    activeClassName: 'bg-primary-600 text-white shadow-xs',
    sections: ['beforeYouStart', 'coreConcept', 'explanation'],
  },
  {
    id: 'summary',
    label: 'الملخص والقوانين',
    labelKey: 'lessonView.tabs.summary',
    activeClassName: 'bg-amber-600 text-white shadow-xs',
    sections: ['summary', 'formulas', 'commonMistakes'],
  },
  {
    id: 'examples',
    label: 'الأمثلة والكتاب',
    labelKey: 'lessonView.tabs.examples',
    activeClassName: 'bg-indigo-600 text-white shadow-xs',
    sections: ['textbook', 'workedExample', 'extraExamples'],
  },
  {
    id: 'flashcards',
    label: 'البطاقات التعليمية',
    labelKey: 'lessonView.tabs.flashcards',
    activeClassName: 'bg-warning-600 text-white shadow-xs',
    sections: ['flashcards'],
  },
  {
    id: 'ministerial',
    label: 'الأسئلة والوزاريات',
    labelKey: 'lessonView.tabs.ministerial',
    activeClassName: 'bg-success-700 text-white shadow-xs',
    sections: ['ministerial'],
  },
  {
    id: 'quiz',
    label: 'اختبر فهمك',
    labelKey: 'lessonView.tabs.quiz',
    activeClassName: 'bg-slate-800 text-white shadow-xs',
    sections: ['tryYourself', 'miniQuiz'],
  },
];

const TAB_SECTION_LOOKUP: Record<LessonTabId, ReadonlySet<LessonSectionId>> = {
  all: new Set(LESSON_TABS[0].sections),
  explanation: new Set(LESSON_TABS[1].sections),
  summary: new Set(LESSON_TABS[2].sections),
  examples: new Set(LESSON_TABS[3].sections),
  flashcards: new Set(LESSON_TABS[4].sections),
  ministerial: new Set(LESSON_TABS[5].sections),
  quiz: new Set(LESSON_TABS[6].sections),
};

export function isSectionVisible(activeTab: LessonTabId, section: LessonSectionId): boolean {
  return TAB_SECTION_LOOKUP[activeTab].has(section);
}

export const EXPLANATION_LEVEL_OPTIONS: ReadonlyArray<{
  key: ExplanationLevel;
  title: string;
  titleKey: string;
  sub: string;
  subKey: string;
  heading: string;
  headingKey: string;
}> = [
  {
    key: 'quick',
    title: '1. سريع جداً',
    titleKey: 'lessonView.levels.quickTitle',
    sub: 'في دقيقتين',
    subKey: 'lessonView.levels.quickSub',
    heading: 'الشرح السريع المركز',
    headingKey: 'lessonView.levels.quickHeading',
  },
  {
    key: 'simplified',
    title: '2. مبسط',
    titleKey: 'lessonView.levels.simplifiedTitle',
    sub: 'تشبيهات واقعية',
    subKey: 'lessonView.levels.simplifiedSub',
    heading: 'الشرح المبسط مع الأمثلة الواقعية',
    headingKey: 'lessonView.levels.simplifiedHeading',
  },
  {
    key: 'detailed',
    title: '3. تفصيلي',
    titleKey: 'lessonView.levels.detailedTitle',
    sub: 'منظم خطوة بخطوة',
    subKey: 'lessonView.levels.detailedSub',
    heading: 'الشرح الأكاديمي المنهجي التفصيلي',
    headingKey: 'lessonView.levels.detailedHeading',
  },
  {
    key: 'advanced',
    title: '4. متقدم',
    titleKey: 'lessonView.levels.advancedTitle',
    sub: 'فخاخ وزارية وحالات خاصة',
    subKey: 'lessonView.levels.advancedSub',
    heading: 'الشرح المتقدم والحالات الخاصة',
    headingKey: 'lessonView.levels.advancedHeading',
  },
];

function normalizeForComparison(text: string | undefined | null): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export type ExplanationLevelAvailability = Record<ExplanationLevel, boolean>;

const PREFERRED_LEVEL_ORDER: ReadonlyArray<ExplanationLevel> = [
  'detailed',
  'simplified',
  'quick',
  'advanced',
];

export function getPreferredAvailableLevel(
  availableLevels: ExplanationLevelAvailability
): ExplanationLevel | null {
  for (const key of PREFERRED_LEVEL_ORDER) {
    if (availableLevels[key]) return key;
  }
  return null;
}

export interface ResolvedExplanationContent {
  primaryHeading: string;
  primaryText: string;
  isLevelFallback: boolean;
  hasLevelVariants: boolean;
  availableLevels: ExplanationLevelAvailability;
  resolvedLevel: ExplanationLevel | null;
  /** Shown only when detailed/core curriculum text carries unique content not already rendered above. */
  extraCurriculumText: string | null;
}

/**
 * Resolves the active explanation text while honestly reporting per-level availability,
 * guaranteeing `detailedExplanation` / `lesson.content` is NEVER rendered twice in the same view,
 * and preserving all unique curriculum content.
 */
export function resolveExplanationContent(
  lesson: Lesson,
  activeLevel: ExplanationLevel,
  lang: AppLanguage = 'ar'
): ResolvedExplanationContent {
  const structured = lesson.structuredContent;
  const levels = structured?.explanationLevels;

  const availableLevels: ExplanationLevelAvailability = {
    quick: Boolean(levels?.quick?.trim()),
    simplified: Boolean(levels?.simplified?.trim()),
    detailed: Boolean(levels?.detailed?.trim()),
    advanced: Boolean(levels?.advanced?.trim()),
  };

  const hasLevelVariants =
    availableLevels.quick ||
    availableLevels.simplified ||
    availableLevels.detailed ||
    availableLevels.advanced;

  const levelMeta =
    EXPLANATION_LEVEL_OPTIONS.find((opt) => opt.key === activeLevel) ||
    EXPLANATION_LEVEL_OPTIONS[2];

  const requestedLevelText = availableLevels[activeLevel]
    ? levels?.[activeLevel]?.trim() || ''
    : '';
  const localizedFallbackContent =
    lang === 'en' && lesson.contentEn?.trim()
      ? lesson.contentEn.trim()
      : lesson.content?.trim() || '';
  const canonicalDetailed =
    structured?.detailedExplanation?.trim() || localizedFallbackContent;

  const primaryText = requestedLevelText || canonicalDetailed;
  const isLevelFallback = Boolean(!requestedLevelText && canonicalDetailed);
  const resolvedLevel: ExplanationLevel | null = requestedLevelText ? activeLevel : null;
  const primaryHeading = requestedLevelText
    ? translate(lang, levelMeta.headingKey)
    : canonicalDetailed
      ? translate(lang, 'lessonView.levels.canonicalHeading')
      : hasLevelVariants
        ? translate(lang, levelMeta.headingKey)
        : translate(lang, 'lessonView.levels.canonicalHeading');

  // Only surface canonicalDetailed as a secondary collapsible block when the user is viewing
  // a *different* non-empty level text that does not already match canonicalDetailed verbatim.
  const normPrimary = normalizeForComparison(primaryText);
  const normDetailed = normalizeForComparison(canonicalDetailed);
  const normLessonContent = normalizeForComparison(lesson.content);

  let extraCurriculumText: string | null = null;
  if (requestedLevelText && normDetailed && normDetailed !== normPrimary) {
    extraCurriculumText = canonicalDetailed;
  } else if (
    !requestedLevelText &&
    structured?.detailedExplanation?.trim() &&
    lesson.content?.trim() &&
    normLessonContent !== normDetailed
  ) {
    // Edge case: lesson has both structured.detailedExplanation and unique legacy lesson.content
    extraCurriculumText = lesson.content.trim();
  }

  return {
    primaryHeading,
    primaryText,
    isLevelFallback,
    hasLevelVariants,
    availableLevels,
    resolvedLevel,
    extraCurriculumText,
  };
}

export interface LessonSummaryData {
  quickRecap: string | null;
  coreConcept: string | null;
  teacherNotes: string | null;
  hasSummaryContent: boolean;
}

/**
 * Gathers real existing summary fields from the lesson without fabricating data.
 */
export function resolveLessonSummary(lesson: Lesson, lang: AppLanguage = 'ar'): LessonSummaryData {
  const structured = lesson.structuredContent;
  const quickRecap = structured?.explanationLevels?.quick?.trim() || null;
  const rawCore = structured?.coreConcept?.trim() || null;
  const coreConcept =
    rawCore && normalizeForComparison(rawCore) !== normalizeForComparison(quickRecap)
      ? rawCore
      : null;
  const teacherNotes =
    (lang === 'en' && lesson.notesEn?.trim() ? lesson.notesEn.trim() : lesson.notes?.trim()) ||
    null;

  const hasFormulas =
    (structured?.formulas && structured.formulas.length > 0) ||
    (lesson.formulas && lesson.formulas.length > 0);
  const hasMistakes = Boolean(structured?.commonMistakes && structured.commonMistakes.length > 0);

  return {
    quickRecap,
    coreConcept,
    teacherNotes,
    hasSummaryContent: Boolean(quickRecap || coreConcept || teacherNotes || hasFormulas || hasMistakes),
  };
}

export interface TextbookPageTarget {
  href: string | null;
  pdfPage: number | null;
  printedPage: number | null;
  displayLabel: string;
  unavailableReason: string | null;
}

function toPositiveInt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) return null;
  return num;
}

/**
 * Builds a safe internal textbook reader link using ONLY real available book ID and page numbers.
 * Never fabricates a page number and never exposes raw PDF storage URLs.
 */
export function resolveTextbookPageTarget(
  page: TextbookPage,
  fallbackTextbookId?: string,
  lessonId?: string,
  lang: AppLanguage = 'ar'
): TextbookPageTarget {
  const bookId = (page.textbookId || fallbackTextbookId || '').trim();
  const pdfPage = toPositiveInt(page.pdfPageNumber) ?? toPositiveInt(page.pageNumber);
  const printedPage = toPositiveInt(page.printedPageNumber) ?? toPositiveInt(page.pageNumber);
  const targetPage = pdfPage ?? printedPage;

  if (!bookId || !targetPage) {
    return {
      href: null,
      pdfPage,
      printedPage,
      displayLabel: printedPage
        ? translate(lang, 'lessonView.textbookPageLabel', { page: printedPage })
        : translate(lang, 'lessonView.textbookPageUnknown'),
      unavailableReason: !bookId
        ? translate(lang, 'lessonView.textbookMissingBook')
        : translate(lang, 'lessonView.textbookMissingPage'),
    };
  }

  const params = new URLSearchParams();
  params.set('page', String(targetPage));
  if (lessonId) {
    params.set('lessonId', lessonId);
  }

  return {
    href: `/student/textbooks/${encodeURIComponent(bookId)}?${params.toString()}`,
    pdfPage,
    printedPage,
    displayLabel:
      printedPage && pdfPage && printedPage !== pdfPage
        ? translate(lang, 'lessonView.textbookPageWithPdf', { printed: printedPage, pdf: pdfPage })
        : translate(lang, 'lessonView.textbookPageLabel', { page: printedPage || pdfPage }),
    unavailableReason: null,
  };
}

/**
 * Resolves the header "Open in textbook reader" link safely.
 * Validates book ID and positive integer page, preferring an exact linked TextbookPage
 * PDF page number when a printed-to-PDF offset exists. Never invents page numbers.
 */
export function resolveLessonTextbookHeaderHref(
  lesson: Pick<Lesson, 'id' | 'textbookDocumentId' | 'textbookPageStart'>,
  textbookPages: ReadonlyArray<TextbookPage>
): string | null {
  const bookId = (lesson.textbookDocumentId || '').trim();
  const startPage = toPositiveInt(lesson.textbookPageStart);

  if (!bookId && textbookPages.length === 0) return null;

  // Prefer the linked page that matches lesson.textbookPageStart (handles PDF page offset).
  if (startPage && textbookPages.length > 0) {
    const matched = textbookPages.find(
      (p) =>
        toPositiveInt(p.printedPageNumber) === startPage ||
        toPositiveInt(p.pageNumber) === startPage
    );
    if (matched) {
      const target = resolveTextbookPageTarget(matched, bookId || undefined, lesson.id);
      if (target.href) return target.href;
    }
  }

  // Fallback to explicit validated lesson document + printed start page.
  if (bookId && startPage) {
    const params = new URLSearchParams();
    params.set('page', String(startPage));
    params.set('lessonId', lesson.id);
    return `/student/textbooks/${encodeURIComponent(bookId)}?${params.toString()}`;
  }

  // Final fallback: first linked TextbookPage that carries a real book ID and page.
  if (textbookPages.length > 0) {
    const firstValid = textbookPages
      .map((p) => resolveTextbookPageTarget(p, bookId || undefined, lesson.id))
      .find((t) => t.href !== null);
    if (firstValid?.href) return firstValid.href;
  }

  return null;
}

export interface AdjacentLessonsResult {
  previousLesson: Lesson | null;
  nextLesson: Lesson | null;
  currentIndex: number;
  totalLessons: number;
}

/**
 * Sorts unit lessons deterministically by `order` (matching `curriculumService.getLessons`)
 * and returns previous/next lessons without altering completion state.
 */
export function getAdjacentLessons(
  unitLessons: ReadonlyArray<Lesson>,
  currentLessonId: string
): AdjacentLessonsResult {
  const sorted = [...unitLessons].sort((a, b) => {
    const orderDiff = (Number(a.order) || 0) - (Number(b.order) || 0);
    if (orderDiff !== 0) return orderDiff;
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeA !== timeB && Number.isFinite(timeA) && Number.isFinite(timeB)) {
      return timeA - timeB;
    }
    return a.id.localeCompare(b.id);
  });

  const idx = sorted.findIndex((item) => item.id === currentLessonId);
  if (idx === -1) {
    return {
      previousLesson: null,
      nextLesson: null,
      currentIndex: -1,
      totalLessons: sorted.length,
    };
  }

  return {
    previousLesson: idx > 0 ? sorted[idx - 1] : null,
    nextLesson: idx < sorted.length - 1 ? sorted[idx + 1] : null,
    currentIndex: idx,
    totalLessons: sorted.length,
  };
}

export interface ReadingModeClasses {
  text: string;
  prose: string;
  cardSurface: string;
  subtleSurface: string;
  mathBlock: string;
  shellTint: string;
}

/**
 * Single source of truth for unified reading mode typography and color tone
 * across EVERY section (explanation, summary, formulas, examples, textbook,
 * ministerial questions, flashcards, try-yourself, and mini-quiz).
 */
export function getReadingModeClasses(
  isReadingMode: boolean,
  fontSize: ReadingFontSize,
  tone: ReadingTone
): ReadingModeClasses {
  const isWarm = isReadingMode && tone === 'warm';

  const text = isReadingMode
    ? fontSize === 'xlarge'
      ? 'text-lg sm:text-xl leading-[2.25] font-medium'
      : fontSize === 'large'
        ? 'text-base sm:text-lg leading-[2.1] font-medium'
        : 'text-sm sm:text-base leading-[1.95]'
    : 'text-sm sm:text-base leading-relaxed';

  const prose = isReadingMode
    ? fontSize === 'xlarge'
      ? 'prose-lg sm:prose-xl [&_p]:leading-[2.25] [&_li]:leading-[2.1]'
      : fontSize === 'large'
        ? 'prose-base sm:prose-lg [&_p]:leading-[2.1] [&_li]:leading-[2]'
        : 'prose-sm sm:prose-base [&_p]:leading-[1.95]'
    : 'prose-sm sm:prose-base prose-slate';

  return {
    text,
    prose,
    cardSurface: isWarm
      ? 'bg-[#FFFDF5] border-amber-200/90 text-slate-900'
      : 'bg-surface-card border-border-hairline text-slate-900',
    subtleSurface: isWarm
      ? 'bg-[#FAF5E6] border-amber-200/70'
      : 'bg-surface-subtle border-border-hairline',
    mathBlock: isReadingMode ? 'py-4 my-3' : 'py-3 my-2',
    shellTint: isWarm ? 'bg-[#FDF8EC]/70 rounded-2xl p-2 sm:p-3 transition-colors motion-reduce:transition-none' : '',
  };
}
