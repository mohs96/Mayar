import type { AnonymizedStudentMetrics } from './types';

// Iraqi & international phone numbers, emails, national IDs, student codes
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IRAQI_PHONE_RE = /(?:\+?964|00964|0)?7[3-9]\d{8}\b/g;
const INTL_PHONE_RE = /\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g;
const STUDENT_CODE_RE = /\b(?:STD|STU|MEAR|IQ)[-_]?\d{4,12}\b/gi;
const LONG_DIGIT_ID_RE = /\b\d{10,18}\b/g;

export function sanitizeTextForLlm(
  input: string,
  extraForbiddenStrings: string[] = []
): { sanitized: string; redactedCount: number } {
  let text = String(input || '');
  let redactedCount = 0;

  const replacePattern = (pattern: RegExp, token: string) => {
    text = text.replace(pattern, () => {
      redactedCount += 1;
      return token;
    });
  };

  replacePattern(EMAIL_RE, '[بريد_محذوف]');
  replacePattern(IRAQI_PHONE_RE, '[هاتف_محذوف]');
  replacePattern(INTL_PHONE_RE, '[هاتف_محذوف]');
  replacePattern(STUDENT_CODE_RE, '[رمز_محذوف]');
  replacePattern(LONG_DIGIT_ID_RE, '[معرف_محذوف]');

  // Strip explicitly known student PII strings (e.g., fullName, uid, parentPhone, school)
  for (const rawSecret of extraForbiddenStrings) {
    const clean = String(rawSecret || '').trim();
    // Only scrub meaningful PII values (>= 3 chars) so single letters like x/y or "م" are never touched
    if (clean.length < 3) continue;
    // Do not accidentally mask common curriculum words
    const genericCurriculumWords = new Set([
      'السادس',
      'العلمي',
      'الإعدادي',
      'الاعدادي',
      'الرياضيات',
      'العراق',
      'الطالب',
      'المدرس',
      'الرياضي',
    ]);
    if (genericCurriculumWords.has(clean)) continue;

    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    text = text.replace(re, () => {
      redactedCount += 1;
      return '[معلومة_شخصية_محمية]';
    });
  }

  return { sanitized: text, redactedCount };
}

/**
 * Strips all personal identifiers (uid, fullName, email, phone, parentPhone,
 * school, governorate, studentCode) and returns strictly anonymized academic metrics.
 */
export function buildAnonymizedStudentMetrics(raw: {
  gradeLevel?: unknown;
  branch?: unknown;
  questionsAnswered?: unknown;
  correctAnswers?: unknown;
  streakDays?: unknown;
  masteredTopics?: Array<{ topic: unknown; accuracy: unknown }>;
  weakTopics?: Array<{ topic: unknown; accuracy: unknown; attempts?: unknown }>;
  mistakeCategorySummary?: Record<string, unknown>;
  recurringMistakePatterns?: Array<{
    topic: unknown;
    category: unknown;
    diagnosis: unknown;
    attemptCount?: unknown;
  }>;
  recentExamScores?: Array<{
    titleOrChapter: unknown;
    percentage: unknown;
    passed: unknown;
  }>;
  activePlanFocusTopics?: unknown[];
  forbiddenPii?: string[];
}): AnonymizedStudentMetrics {
  const forbidden = raw.forbiddenPii || [];
  const questionsAnswered = Math.max(0, Math.round(Number(raw.questionsAnswered || 0)));
  const correctAnswers = Math.max(0, Math.round(Number(raw.correctAnswers || 0)));
  const computedAccuracy =
    questionsAnswered > 0 ? Math.round((correctAnswers / questionsAnswered) * 100) : 0;

  const categorySummary: Record<string, number> = {};
  if (raw.mistakeCategorySummary && typeof raw.mistakeCategorySummary === 'object') {
    for (const [k, v] of Object.entries(raw.mistakeCategorySummary)) {
      const cleanKey = sanitizeTextForLlm(k, forbidden).sanitized.slice(0, 60);
      const count = Math.max(0, Math.round(Number(v || 0)));
      if (cleanKey && count > 0) {
        categorySummary[cleanKey] = count;
      }
    }
  }

  return {
    gradeLevel: 'السادس الإعدادي',
    branch: String(raw.branch || 'العلمي').includes('أدبي') ? 'الأدبي' : 'العلمي',
    questionsAnswered,
    correctAnswers,
    overallAccuracyPercent: Math.min(100, Math.max(0, computedAccuracy)),
    streakDays: Math.max(0, Math.round(Number(raw.streakDays || 0))),
    masteredTopics: (raw.masteredTopics || []).slice(0, 10).map((t) => ({
      topic: sanitizeTextForLlm(String(t.topic || 'موضوع عام'), forbidden).sanitized.slice(0, 120),
      accuracy: Math.min(100, Math.max(0, Math.round(Number(t.accuracy || 0)))),
    })),
    weakTopics: (raw.weakTopics || []).slice(0, 10).map((t) => ({
      topic: sanitizeTextForLlm(String(t.topic || 'موضوع عام'), forbidden).sanitized.slice(0, 120),
      accuracy: Math.min(100, Math.max(0, Math.round(Number(t.accuracy || 0)))),
      attempts: Math.max(1, Math.round(Number(t.attempts || 1))),
    })),
    mistakeCategorySummary: categorySummary,
    recurringMistakePatterns: (raw.recurringMistakePatterns || []).slice(0, 10).map((m) => ({
      topic: sanitizeTextForLlm(String(m.topic || 'عام'), forbidden).sanitized.slice(0, 100),
      category: sanitizeTextForLlm(String(m.category || 'Conceptual'), forbidden).sanitized.slice(0, 60),
      diagnosis: sanitizeTextForLlm(String(m.diagnosis || ''), forbidden).sanitized.slice(0, 260),
      attemptCount: Math.max(1, Math.round(Number(m.attemptCount || 1))),
    })),
    recentExamScores: (raw.recentExamScores || []).slice(0, 8).map((e) => ({
      titleOrChapter: sanitizeTextForLlm(String(e.titleOrChapter || 'اختبار'), forbidden).sanitized.slice(0, 100),
      percentage: Math.min(100, Math.max(0, Math.round(Number(e.percentage || 0)))),
      passed: Boolean(e.passed),
    })),
    activePlanFocusTopics: (raw.activePlanFocusTopics || [])
      .slice(0, 8)
      .map((t) => sanitizeTextForLlm(String(t || ''), forbidden).sanitized.slice(0, 100))
      .filter(Boolean),
  };
}

/**
 * Runtime audit assertion used in tests and safety checks to guarantee no PII
 * (emails, Iraqi phone numbers, explicit student names/UIDs) appears in prompt text.
 */
export function detectLeakedPiiInPayload(
  payloadText: string,
  forbiddenValues: string[] = []
): string[] {
  const leaks: string[] = [];
  if (EMAIL_RE.test(payloadText)) leaks.push('email_pattern');
  EMAIL_RE.lastIndex = 0;

  if (IRAQI_PHONE_RE.test(payloadText)) leaks.push('iraqi_phone_pattern');
  IRAQI_PHONE_RE.lastIndex = 0;

  if (STUDENT_CODE_RE.test(payloadText)) leaks.push('student_code_pattern');
  STUDENT_CODE_RE.lastIndex = 0;

  const lower = payloadText.toLowerCase();
  for (const val of forbiddenValues) {
    const clean = String(val || '').trim().toLowerCase();
    if (clean.length >= 4 && lower.includes(clean)) {
      leaks.push(`forbidden_value:${clean.slice(0, 6)}...`);
    }
  }
  return leaks;
}
