import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractArabicChapterNumber,
  matchChapterToSupabaseUnit,
  normalizeQuizletStudyPayload,
  normalizeStructuredTopicsToQuizletPayload,
  type SupabaseChapterCandidate,
} from '../../../shared/quizletCurriculumNormalizer';
import { IRAQI_MATH_CHAPTERS } from '../../../src/lib/curriculum/iraqiMathChapters';

test('extractArabicChapterNumber handles codes, Arabic ordinals, and Arabic-Indic digits', () => {
  assert.equal(extractArabicChapterNumber('CH1'), 1);
  assert.equal(extractArabicChapterNumber('chapter-3'), 3);
  assert.equal(extractArabicChapterNumber('U4'), 4);
  assert.equal(extractArabicChapterNumber('الفصل الأول: الأعداد المركبة'), 1);
  assert.equal(extractArabicChapterNumber('الفصل الثاني'), 2);
  assert.equal(extractArabicChapterNumber('الفصل الثالث: تطبيقات التفاضل'), 3);
  assert.equal(extractArabicChapterNumber('الفصل ٤'), 4);
  assert.equal(extractArabicChapterNumber('الفصل السادس: الهندسة الفضائية'), 6);
  assert.equal(extractArabicChapterNumber('مراجعة عامة'), null);
});

test('matchChapterToSupabaseUnit deterministically matches by ID, title, and chapter number with math preference', () => {
  const candidates: SupabaseChapterCandidate[] = [
    {
      id: 'unit-phys-1',
      textbook_id: 'book-phys',
      textbook_title: 'فيزياء السادس العلمي',
      unit_code: 'CH1',
      title: 'الفصل الأول: المتسعات',
      exercise_count: 50,
    },
    {
      id: 'unit-math-1',
      textbook_id: 'book-math',
      textbook_title: 'رياضيات السادس العلمي',
      unit_code: 'CH1',
      title: 'الفصل الأول: الأعداد المركبة',
      exercise_count: 12,
      flashcards_count: 8,
    },
    {
      id: 'unit-math-4-alt',
      textbook_id: 'book-math',
      textbook_title: 'رياضيات السادس العلمي',
      unit_code: 'CH4',
      title: 'التكامل وتطبيقاته',
      exercise_count: 10,
      flashcards_count: 5,
    },
    {
      id: 'unit-math-6-num',
      textbook_id: 'book-math',
      textbook_title: 'رياضيات السادس العلمي',
      unit_code: 'U6',
      title: 'الوحدة 6',
      exercise_count: 4,
    },
  ];

  const ch1 = IRAQI_MATH_CHAPTERS.find((c) => c.id === 'chapter-1')!;
  const matched1 = matchChapterToSupabaseUnit(ch1, candidates);
  assert.equal(matched1?.id, 'unit-math-1');

  const ch4 = IRAQI_MATH_CHAPTERS.find((c) => c.id === 'chapter-4')!;
  const matched4 = matchChapterToSupabaseUnit(ch4, candidates);
  assert.equal(matched4?.id, 'unit-math-4-alt');

  const ch6 = IRAQI_MATH_CHAPTERS.find((c) => c.id === 'chapter-6')!;
  const matched6 = matchChapterToSupabaseUnit(ch6, candidates);
  assert.equal(matched6?.id, 'unit-math-6-num');

  // Exact ID match always wins
  const exactMatched = matchChapterToSupabaseUnit(ch1, [
    { id: 'chapter-1', textbook_id: 'b1', title: 'Custom' },
    ...candidates,
  ]);
  assert.equal(exactMatched?.id, 'chapter-1');
});

test('matchChapterToSupabaseUnit prefers math textbook over physics when only chapter number matches', () => {
  const ch2 = IRAQI_MATH_CHAPTERS.find((c) => c.id === 'chapter-2')!;
  const matched = matchChapterToSupabaseUnit(ch2, [
    {
      id: 'phys-2',
      textbook_id: 'bp',
      textbook_title: 'الفيزياء',
      unit_code: 'CH2',
      title: 'الفصل الثاني',
      exercise_count: 100,
    },
    {
      id: 'math-2',
      textbook_id: 'bm',
      textbook_title: 'الرياضيات',
      unit_code: 'CH2',
      title: 'الفصل الثاني',
      exercise_count: 3,
    },
  ]);
  assert.equal(matched?.id, 'math-2');
});

test('normalizeQuizletStudyPayload guarantees non-null arrays, deduplicates exercises, and sorts ladder by level', () => {
  const normalized = normalizeQuizletStudyPayload(
    {
      explanationLadder: [
        {
          id: 'ex-lvl3',
          problem_set_id: 'ps',
          unit_id: 'u1',
          textbook_id: 't1',
          lesson_title: 'L1',
          exercise_code: null,
          sub_part: null,
          source_page_number: null,
          title: 'Q3',
          statement: 's3',
          difficulty: 'hard',
          marks: null,
          is_ministerial: false,
          source_label: null,
          source_year: null,
          source_round: null,
          tags: [],
          order_index: 1,
          status: 'published',
          track: 'explanation',
          origin: 'textbook',
          level: 3,
          solution: null,
        },
        {
          id: 'ex-lvl1',
          problem_set_id: 'ps',
          unit_id: 'u1',
          textbook_id: 't1',
          lesson_title: 'L1',
          exercise_code: null,
          sub_part: null,
          source_page_number: null,
          title: 'Q1',
          statement: 's1',
          difficulty: 'easy',
          marks: null,
          is_ministerial: false,
          source_label: null,
          source_year: null,
          source_round: null,
          tags: [],
          order_index: 2,
          status: 'published',
          track: 'explanation',
          origin: 'textbook',
          level: 1,
          solution: null,
        },
        {
          id: 'ex-lvl1',
          problem_set_id: 'ps',
          unit_id: 'u1',
          textbook_id: 't1',
          lesson_title: 'L1',
          exercise_code: null,
          sub_part: null,
          source_page_number: null,
          title: 'Q1-dup',
          statement: 's1',
          difficulty: 'easy',
          marks: null,
          is_ministerial: false,
          source_label: null,
          source_year: null,
          source_round: null,
          tags: [],
          order_index: 2,
          status: 'published',
          track: 'explanation',
          origin: 'textbook',
          level: 1,
          solution: null,
        },
      ],
    },
    { id: 'fallback-ch', title: 'فصل افتراضي' }
  );

  assert.equal(normalized.chapter.id, 'fallback-ch');
  assert.equal(normalized.explanationLadder.length, 2);
  assert.equal(normalized.explanationLadder[0].id, 'ex-lvl1');
  assert.equal(normalized.explanationLadder[1].id, 'ex-lvl3');
  assert.ok(Array.isArray(normalized.homeworkBank));
  assert.ok(Array.isArray(normalized.examBank));
  assert.ok(Array.isArray(normalized.ministerialBank));
  assert.ok(Array.isArray(normalized.commonMistakes));
  assert.ok(Array.isArray(normalized.flashcards));
  assert.ok(Array.isArray(normalized.chunks));
  assert.ok(Array.isArray(normalized.lessons));
});

test('normalizeStructuredTopicsToQuizletPayload converts Firestore topics into complete QuizletStudyPayload', () => {
  const payload = normalizeStructuredTopicsToQuizletPayload(
    {
      id: 'chapter-1',
      title: 'الفصل الأول: الأعداد المركبة',
      subtitle: 'العمليات الجبرية ومبرهنة ديموافر',
    },
    [
      {
        id: 'topic-demoivre',
        chapterId: 'chapter-1',
        title: 'مبرهنة ديموافر',
        summary: 'صيغة القوى للعدد المركب بالصيغة القطبية.',
        order: 2,
        solvedExamples: [
          {
            id: 'ex-1',
            question: 'احسب $(1+i)^4$',
            ministerialYear: '2022 دور أول',
            steps: [
              { title: 'المقياس', mathLatex: 'r = \\sqrt{2}', whyExplanation: 'نحسب الجذر التربيعي' },
              { title: 'النتيجة', mathLatex: '-4', whyExplanation: 'بتطبيق مبرهنة ديموافر' },
            ],
            commonMistake: 'نسيان إشارة السالب عند رفع $\\cos$ و $\\sin$',
          },
        ],
        flashcards: [
          {
            id: 'fc-1',
            front: 'قانون ديموافر',
            backLatex: '(\\cos\\theta + i\\sin\\theta)^n = \\cos n\\theta + i\\sin n\\theta',
            example: 'n = 3',
          },
        ],
      },
      {
        id: 'topic-intro',
        chapterId: 'chapter-1',
        title: 'مقدمة الأعداد المركبة',
        summary: 'تعريف الوحدة التخيلية $i^2 = -1$.',
        order: 1,
        solvedExamples: [],
        flashcards: [],
      },
    ]
  );

  assert.equal(payload.chapter.id, 'chapter-1');
  assert.equal(payload.lessons.length, 2);
  assert.equal(payload.lessons[0].id, 'topic-intro');
  assert.equal(payload.lessons[1].id, 'topic-demoivre');
  assert.equal(payload.chunks.length, 2);
  assert.equal(payload.explanationLadder.length, 1);
  assert.equal(payload.ministerialBank.length, 1);
  assert.equal(payload.ministerialBank[0].is_ministerial, true);
  assert.equal(payload.ministerialBank[0].source_year, 2022);
  assert.equal(payload.ministerialBank[0].solution?.steps.length, 2);
  assert.equal(payload.ministerialBank[0].solution?.final_answer, '-4');
  assert.equal(payload.commonMistakes.length, 1);
  assert.equal(payload.flashcards.length, 1);
  assert.equal(payload.flashcards[0].front_prompt, 'قانون ديموافر');
});
