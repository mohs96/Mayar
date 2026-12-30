import type {
  QuizletCommonMistakeItem,
  QuizletExerciseItem,
  QuizletFlashcardItem,
  QuizletSolutionStep,
  QuizletStudyPayload,
} from './smartCurriculumTypes';

export interface SupabaseChapterCandidate {
  id: string;
  textbook_id: string;
  textbook_title?: string | null;
  unit_code?: string | null;
  title: string;
  summary?: string | null;
  order_index?: number | null;
  exercise_count?: number;
  ministerial_count?: number;
  flashcards_count?: number;
  chunks_count?: number;
}

export interface LegacyChapterSeedLike {
  id: string;
  order: number;
  title: string;
  shortTitle: string;
  subtitle?: string;
}

export interface LegacySolvedExampleStepLike {
  id?: string;
  title?: string;
  mathLatex?: string;
  whyExplanation?: string;
}

export interface LegacySolvedExampleLike {
  id?: string;
  question?: string;
  ministerialYear?: string;
  steps?: LegacySolvedExampleStepLike[];
  commonMistake?: string;
}

export interface LegacyFlashcardLike {
  id?: string;
  front?: string;
  backLatex?: string;
  example?: string;
}

export interface LegacyStructuredTopicLike {
  id: string;
  chapterId: string;
  chapterTitle?: string;
  title: string;
  summary?: string;
  order?: number;
  solvedExamples?: LegacySolvedExampleLike[];
  flashcards?: LegacyFlashcardLike[];
}

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const ARABIC_ORDINALS: Array<[RegExp, number]> = [
  [/الاول|الأول|اول/, 1],
  [/الثاني|ثاني/, 2],
  [/الثالث|ثالث/, 3],
  [/الرابع|رابع/, 4],
  [/الخامس|خامس/, 5],
  [/السادس|سادس/, 6],
  [/السابع|سابع/, 7],
  [/الثامن|ثامن/, 8],
  [/التاسع|تاسع/, 9],
  [/العاشر|عاشر/, 10],
];

export function normalizeArabicKey(raw?: string | null): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => ARABIC_INDIC_DIGIT_MAP[d] || d)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractArabicChapterNumber(raw?: string | null): number | null {
  const norm = normalizeArabicKey(raw);
  if (!norm) return null;

  const codeMatch = /\b(?:chapter|ch|unit|u)\s*[-_:]?\s*([1-9]\d?)\b/i.exec(norm);
  if (codeMatch) {
    const n = Number(codeMatch[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
  }

  const arDigitMatch = /(?:الفصل|فصل|الوحده|وحده)\s*[-_:]?\s*([1-9]\d?)\b/.exec(norm);
  if (arDigitMatch) {
    const n = Number(arDigitMatch[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
  }

  const pureNum = /^([1-9]\d?)$/.exec(norm);
  if (pureNum) {
    const n = Number(pureNum[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
  }

  for (const [pattern, num] of ARABIC_ORDINALS) {
    if (new RegExp(`(?:الفصل|فصل|الوحده|وحده)\\s+${pattern.source}`).test(norm)) {
      return num;
    }
  }

  return null;
}

function scoreCandidateContent(c: SupabaseChapterCandidate): number {
  return (
    (Number(c.exercise_count) || 0) * 3 +
    (Number(c.flashcards_count) || 0) * 2 +
    (Number(c.chunks_count) || 0)
  );
}

/**
 * Deterministically maps a canonical student curriculum chapter (`chapter-1`..`chapter-6`)
 * to its published Supabase `textbook_units` chapter candidate.
 */
export function matchChapterToSupabaseUnit(
  chapter: LegacyChapterSeedLike,
  candidates: SupabaseChapterCandidate[]
): SupabaseChapterCandidate | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  // 1. Exact ID match
  const exact = candidates.find((c) => c.id === chapter.id);
  if (exact) return exact;

  const targetShort = normalizeArabicKey(chapter.shortTitle);
  const targetTitle = normalizeArabicKey(chapter.title);

  // 2. Normalized title match (prefer highest published content score)
  const titleMatches = candidates.filter((c) => {
    const candTitle = normalizeArabicKey(c.title);
    if (!candTitle) return false;
    if (targetShort && (candTitle === targetShort || candTitle.includes(targetShort))) return true;
    if (targetTitle && (candTitle === targetTitle || candTitle.includes(targetTitle))) return true;
    return false;
  });
  if (titleMatches.length > 0) {
    return [...titleMatches].sort((a, b) => scoreCandidateContent(b) - scoreCandidateContent(a))[0];
  }

  // 3. Explicit chapter number match via unit_code or title (prefer math textbook, then content score)
  const numMatches = candidates.filter((c) => {
    const numFromCode = extractArabicChapterNumber(c.unit_code);
    const numFromTitle = extractArabicChapterNumber(c.title);
    return numFromCode === chapter.order || numFromTitle === chapter.order;
  });
  if (numMatches.length > 0) {
    const isMathBook = (c: SupabaseChapterCandidate) =>
      /رياضيات|math/i.test(String(c.textbook_title || ''));
    return [...numMatches].sort((a, b) => {
      const mathDiff = Number(isMathBook(b)) - Number(isMathBook(a));
      if (mathDiff !== 0) return mathDiff;
      return scoreCandidateContent(b) - scoreCandidateContent(a);
    })[0];
  }

  return null;
}

function dedupeExercisesById(items: QuizletExerciseItem[]): QuizletExerciseItem[] {
  const map = new Map<string, QuizletExerciseItem>();
  for (const item of items) {
    if (item && item.id) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Normalizes any QuizletStudyPayload into a guaranteed, non-null contract
 * with sorted explanation ladder and consistent arrays.
 */
export function normalizeQuizletStudyPayload(
  raw: Partial<QuizletStudyPayload> | null | undefined,
  fallbackChapter?: {
    id: string;
    title: string;
    textbook_id?: string;
    summary?: string | null;
  }
): QuizletStudyPayload {
  const source = raw || {};
  const chapterObj = source.chapter;

  const explanationLadder = dedupeExercisesById(
    Array.isArray(source.explanationLadder) ? source.explanationLadder : []
  ).sort((a, b) => (Number(a.level) || 0) - (Number(b.level) || 0) || (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const homeworkBank = dedupeExercisesById(
    Array.isArray(source.homeworkBank) ? source.homeworkBank : []
  ).sort((a, b) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const examBank = dedupeExercisesById(
    Array.isArray(source.examBank) ? source.examBank : []
  ).sort((a, b) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const ministerialBank = dedupeExercisesById(
    Array.isArray(source.ministerialBank) ? source.ministerialBank : []
  ).sort((a, b) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const flashcards = (Array.isArray(source.flashcards) ? source.flashcards : [])
    .filter((f): f is QuizletFlashcardItem => Boolean(f && f.id && f.front_prompt))
    .sort((a, b) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const lessons = (Array.isArray(source.lessons) ? source.lessons : [])
    .filter((l) => Boolean(l && l.id && l.title))
    .sort((a, b) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0));

  const chunks = Array.isArray(source.chunks) ? source.chunks.filter((c) => Boolean(c && c.id)) : [];
  const commonMistakes = Array.isArray(source.commonMistakes)
    ? source.commonMistakes.filter((m): m is QuizletCommonMistakeItem => Boolean(m && m.id && m.mistake))
    : [];

  return {
    chapter: {
      id: chapterObj?.id || fallbackChapter?.id || '',
      textbook_id: chapterObj?.textbook_id || fallbackChapter?.textbook_id || '',
      unit_code: chapterObj?.unit_code ?? null,
      title: chapterObj?.title || fallbackChapter?.title || 'الفصل الدراسي',
      summary: chapterObj?.summary ?? fallbackChapter?.summary ?? null,
      page_start: chapterObj?.page_start ?? null,
      page_end: chapterObj?.page_end ?? null,
    },
    lessons,
    telegramUrl: typeof source.telegramUrl === 'string' && source.telegramUrl.trim() ? source.telegramUrl : null,
    chunks,
    explanationLadder,
    homeworkBank,
    examBank,
    ministerialBank,
    commonMistakes,
    flashcards,
  };
}

/**
 * Converts legacy Firestore `curriculum_structured_topics` records into the exact
 * canonical `QuizletStudyPayload` contract so both views share one renderer.
 */
export function normalizeStructuredTopicsToQuizletPayload(
  chapter: { id: string; title: string; subtitle?: string | null; textbook_id?: string },
  topics: LegacyStructuredTopicLike[]
): QuizletStudyPayload {
  const safeTopics = Array.isArray(topics)
    ? [...topics].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    : [];

  const lessons: QuizletStudyPayload['lessons'] = [];
  const chunks: QuizletStudyPayload['chunks'] = [];
  const explanationLadder: QuizletExerciseItem[] = [];
  const ministerialBank: QuizletExerciseItem[] = [];
  const commonMistakes: QuizletCommonMistakeItem[] = [];
  const flashcards: QuizletFlashcardItem[] = [];

  let exerciseOrder = 0;
  let flashcardOrder = 0;

  for (let tIdx = 0; tIdx < safeTopics.length; tIdx += 1) {
    const topic = safeTopics[tIdx];
    const lessonId = topic.id || `legacy_topic_${tIdx + 1}`;
    const lessonTitle = String(topic.title || `موضوع ${tIdx + 1}`).trim();
    const summary = String(topic.summary || '').trim();

    lessons.push({
      id: lessonId,
      unit_code: `L${tIdx + 1}`,
      title: lessonTitle,
      summary: summary || null,
      page_start: null,
      page_end: null,
      order_index: typeof topic.order === 'number' ? topic.order : tIdx,
    });

    if (summary) {
      chunks.push({
        id: `legacy_chunk_${lessonId}`,
        unit_id: lessonId,
        lesson_title: lessonTitle,
        page_number: null,
        block_type: 'concept',
        title: lessonTitle,
        content_markdown: summary,
        metadata: { source: 'firestore_structured_topic' },
        status: 'published',
      });
    }

    const solvedExamples = Array.isArray(topic.solvedExamples) ? topic.solvedExamples : [];
    for (let eIdx = 0; eIdx < solvedExamples.length; eIdx += 1) {
      const ex = solvedExamples[eIdx];
      const questionText = String(ex?.question || '').trim();
      if (!questionText) continue;

      const exId = ex?.id || `legacy_ex_${lessonId}_${eIdx + 1}`;
      const ministerialYearStr = String(ex?.ministerialYear || '').trim();
      const isMinisterial = ministerialYearStr.length > 0;
      const yearNumMatch = /(19|20)\d{2}/.exec(ministerialYearStr);
      const sourceYear = yearNumMatch ? Number(yearNumMatch[0]) : null;

      const rawSteps = Array.isArray(ex?.steps) ? ex.steps : [];
      const steps: QuizletSolutionStep[] = rawSteps.map((s, sIdx) => ({
        step_number: sIdx + 1,
        title: String(s?.title || `الخطوة ${sIdx + 1}`).trim(),
        body: String(s?.whyExplanation || '').trim(),
        math_latex: String(s?.mathLatex || '').trim() || undefined,
        why_explanation: String(s?.whyExplanation || '').trim() || undefined,
        step_type: sIdx === rawSteps.length - 1 ? 'conclusion' : 'derivation',
      }));

      const lastStepLatex = steps.length > 0 ? steps[steps.length - 1].math_latex || null : null;
      const level = isMinisterial ? 3 : steps.length >= 4 ? 2 : 1;
      const difficulty = isMinisterial ? 'hard' : steps.length >= 4 ? 'medium' : 'easy';

      const item: QuizletExerciseItem = {
        id: exId,
        problem_set_id: `legacy_ps_${lessonId}`,
        unit_id: lessonId,
        textbook_id: chapter.textbook_id || '',
        lesson_title: lessonTitle,
        exercise_code: isMinisterial ? 'وزاري' : `م${eIdx + 1}`,
        sub_part: null,
        source_page_number: null,
        title: `${lessonTitle} — ${isMinisterial ? `سؤال وزاري (${ministerialYearStr})` : `مثال محلول ${eIdx + 1}`}`,
        statement: questionText,
        difficulty,
        marks: isMinisterial ? 10 : null,
        is_ministerial: isMinisterial,
        source_label: isMinisterial ? ministerialYearStr : 'منهج مهيكل',
        source_year: sourceYear,
        source_round: null,
        tags: isMinisterial ? ['track:explanation', 'origin:ministerial'] : ['track:explanation'],
        order_index: exerciseOrder,
        status: 'published',
        track: 'explanation',
        origin: isMinisterial ? 'ministerial' : 'textbook',
        level,
        solution:
          steps.length > 0 || ex?.commonMistake
            ? {
                id: `legacy_sol_${exId}`,
                exercise_id: exId,
                author_label: 'مِعيار',
                method_title: 'الحل النموذجي خطوة بخطوة',
                steps,
                final_answer: lastStepLatex,
                common_mistake: ex?.commonMistake ? String(ex.commonMistake).trim() : null,
                is_primary: true,
                is_verified: true,
                verification_status: 'verified',
                source_page_number: null,
                status: 'published',
              }
            : null,
      };

      exerciseOrder += 1;
      explanationLadder.push(item);
      if (isMinisterial) {
        ministerialBank.push(item);
      }

      if (ex?.commonMistake && String(ex.commonMistake).trim()) {
        commonMistakes.push({
          id: `legacy_cm_${exId}`,
          unitId: lessonId,
          lessonTitle,
          title: `تنبيه أثناء حل: ${lessonTitle}`,
          mistake: String(ex.commonMistake).trim(),
          relatedExerciseId: exId,
        });
      }
    }

    const topicCards = Array.isArray(topic.flashcards) ? topic.flashcards : [];
    for (let fIdx = 0; fIdx < topicCards.length; fIdx += 1) {
      const card = topicCards[fIdx];
      const front = String(card?.front || '').trim();
      const backLatex = String(card?.backLatex || '').trim();
      if (!front) continue;

      flashcards.push({
        id: card?.id || `legacy_fc_${lessonId}_${fIdx + 1}`,
        unit_id: lessonId,
        exercise_id: null,
        textbook_id: chapter.textbook_id || null,
        lesson_title: lessonTitle,
        front_prompt: front,
        back_content: backLatex || String(card?.example || '').trim() || front,
        back_latex: backLatex || null,
        example: card?.example ? String(card.example).trim() : null,
        tags: ['source:structured_topic'],
        order_index: flashcardOrder,
        status: 'published',
      });
      flashcardOrder += 1;
    }
  }

  return normalizeQuizletStudyPayload(
    {
      chapter: {
        id: chapter.id,
        textbook_id: chapter.textbook_id || '',
        unit_code: null,
        title: chapter.title,
        summary: chapter.subtitle ?? null,
        page_start: null,
        page_end: null,
      },
      lessons,
      telegramUrl: null,
      chunks,
      explanationLadder,
      homeworkBank: [],
      examBank: [],
      ministerialBank,
      commonMistakes,
      flashcards,
    },
    {
      id: chapter.id,
      title: chapter.title,
      textbook_id: chapter.textbook_id || '',
      summary: chapter.subtitle ?? null,
    }
  );
}
