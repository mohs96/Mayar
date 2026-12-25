import crypto from 'crypto';

/**
 * Math-Safe Arabic & Equation Normalizer for Miyar Smart Q&A Memory ("ذاكرة مِعيار الذكية").
 *
 * CRITICAL SAFETY GUARANTEE:
 * Whenever two questions contain ANY numbers, operators, LaTeX commands, or algebraic expressions,
 * semantic matching MUST require an EXACT 100% `mathSignature` equality so `x^2 + 4 = 0` NEVER
 * collides with `x^2 - 4 = 0`.
 */

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const INQUIRY_PREFIX_PATTERNS: RegExp[] = [
  /^(?:السلام عليكم|مرحبا|هلو|اهلا|يا استاذ|استاذ|لو سمحت|من فضلك)\s+/i,
  /^(?:ممكن\s+تشرحلي|ممكن\s+تشرح\s+لي|ممكن\s+توضحلي|ممكن\s+توضح\s+لي|ممكن\s+تحل|ممكن\s+تساعدني\s+في|ممكن)\s+/i,
  /^(?:اريد\s+افهم|اريد\s+اعرف|اريد\s+حل|أريد\s+فهم|أريد\s+معرفة)\s+/i,
  /^(?:شلون\s+احل|شلون\s+نحل|شلون\s+اطلع|شلون\s+نطلع|شلون\s+استخدم|شلون\s+افهم|شلون)\s+/i,
  /^(?:كيف\s+احل|كيف\s+نحل|كيف\s+اطلع|كيف\s+نطلع|كيف\s+استخدم|كيف\s+افهم|كيف\s+يمكن\s+حل|كيف\s+يمكن|كيف)\s+/i,
  /^(?:اشرحلي|اشرح\s+لي|وضحلي|وضح\s+لي|علمني|فهمني|كلي|قول\s+لي|قل\s+لي)\s+/i,
  /^(?:شنو\s+هو|شنو\s+هي|شنو\s+معني|شنو\s+الفرق\s+بين|شنو|ما\s+هو|ما\s+هي|ما\s+معني)\s+/i,
  /^(?:can you explain|how do i solve|how to solve|please explain|explain to me|explain)\s+/i,
];

const FOLLOW_UP_CUES: RegExp[] = [
  /الخطو[ةه]/,
  /خطو[ةه]\s+(?:الأول|الاول|الثاني|الثالث|الأخير|الاخير|رقم|\d)/,
  /عيد(?:\s+الشرح|\s+لي|\s+ها)?/,
  /أعد/,
  /ما\s*فهمت/,
  /لم\s*افهم/,
  /مثال\s*ثان[يٍ]/,
  /سؤال\s*ثان[يٍ]/,
  /ليش\s*هيج/,
  /ليش\s*(?:صار|طلع|حطينا|قسمنا|ضربنا|غيرنا|سالب|موجب)/,
  /صحح\s*حلي/,
  /افحص\s*حلي/,
  /شوف\s*حلي/,
  /\bحلي\b/,
  /\bكمل\b/,
  /\bوبعدين\b/,
  /\bهيج\b/,
  /\bهذا\s+(?:الجزء|السطر|المثال)/,
  /\bstep\s+\d/i,
  /\bexplain\s+again\b/i,
  /\bdon'?t\s+understand\b/i,
  /\banother\s+example\b/i,
  /\bmy\s+solution\b/i,
  /\bcheck\s+my\b/i,
];

const LATEX_CMD_RE =
  /\\(?:int|iint|oint|frac|dfrac|tfrac|sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|sqrt|cbrt|ln|log|exp|lim|sum|prod|infty|pi|theta|omega|alpha|beta|gamma|delta|Delta|phi|lambda|pm|mp|le|leq|ge|geq|ne|neq|approx|equiv|to|rightarrow|Rightarrow|leftrightarrow|cdot|times|div|overline|bar|hat|vec|partial|degree|perp|parallel)\b/g;

// Recognize compact mathematical expressions containing variables/digits & operators
const MATH_EXPR_CHUNK_RE =
  /\$[^$]+\$|\\(?:[a-zA-Z]+)(?:\{[^{}]*\}|\[[^[\]]*\])*|[a-zA-Z0-9سصعتنهبأجدم]+(?:\s*(?:\^|_|\+|-|\*|\/|=|<|>|≤|≥|≠)\s*[a-zA-Z0-9سصعتنهبأجدم()\\^{}]+)+/g;

function normalizeDigitsAndSymbols(input: string): string {
  return String(input || '')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGIT_MAP[ch] ?? ch)
    .replace(/[−–—]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√/g, '\\sqrt')
    .replace(/π/g, '\\pi')
    .replace(/θ/g, '\\theta')
    .replace(/ω/g, '\\omega')
    .replace(/∞/g, '\\infty')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=');
}

/**
 * Normalizes Arabic & Iraqi mathematical inquiry text for exact hash & semantic comparison
 * while keeping original wording untouched for UI display.
 */
export function normalizeArabicQuestion(text: string): string {
  let out = normalizeDigitsAndSymbols(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

  // Keep math-relevant operators briefly? Remove punctuation noise for Arabic text normalization
  out = out
    .replace(/[؟?!.,،؛:"'«»`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip up to 2 leading colloquial/formal inquiry prefixes
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const pattern of INQUIRY_PREFIX_PATTERNS) {
      const next = out.replace(pattern, '').trim();
      if (next !== out && next.length >= 4) {
        out = next;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }

  return out.replace(/\s+/g, ' ').trim();
}

export interface MathSignatureResult {
  signature: string;
  hasMathTokens: boolean;
  tokens: string[];
}

/**
 * Extracts a strict, sign-preserving canonical signature of ALL numbers, operators,
 * LaTeX commands, and algebraic expressions inside a question.
 *
 * `x^2 + 4 = 0` -> contains `EXPR:x^2+4=0|NUM:0,2,4|OP:+,=,^`
 * `x^2 - 4 = 0` -> contains `EXPR:x^2-4=0|NUM:0,2,4|OP:-,=,^`
 * These two signatures are GUARANTEED to differ.
 */
export function extractMathSignature(text: string): MathSignatureResult {
  const clean = normalizeDigitsAndSymbols(text)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .trim();

  if (!clean) {
    return { signature: '', hasMathTokens: false, tokens: [] };
  }

  const exprTokens: string[] = [];
  const rawExprs = clean.match(MATH_EXPR_CHUNK_RE) || [];
  for (const raw of rawExprs) {
    const compact = raw
      .replace(/\$/g, '')
      .replace(/\s+/g, '')
      .toLowerCase();
    if (compact.length >= 1) {
      exprTokens.push(compact);
    }
  }

  const latexCmds = (clean.match(LATEX_CMD_RE) || []).map((c) => c.toLowerCase());
  const numbers = clean.match(/\d+(?:\.\d+)?/g) || [];
  const operators = clean.match(/<=|>=|!=|[+\-*/=<>^]/g) || [];

  // Standalone single-letter algebraic variables (x, y, z, i, etc.)
  const singleVars =
    clean.match(/(?<![\p{L}\p{N}\\])[xyzwiabcrnk](?![\p{L}\p{N}])/gu)?.map((v) => v.toLowerCase()) ||
    [];

  // Treat "i" carefully? If it appears next to math or in Arabic text, Arabic doesn't use Latin 'i' as a word
  const hasMathTokens =
    exprTokens.length > 0 ||
    latexCmds.length > 0 ||
    numbers.length > 0 ||
    operators.length > 0 ||
    singleVars.length > 0;

  if (!hasMathTokens) {
    return { signature: '', hasMathTokens: false, tokens: [] };
  }

  // Canonicalize each category while preserving sign/operator multiplicity and exact order inside each expression
  const sortedExprs = [...exprTokens].sort();
  const sortedCmds = [...latexCmds].sort();
  const sortedNums = [...numbers].sort();
  const sortedOps = [...operators].sort();
  const sortedVars = [...singleVars].sort();

  const parts: string[] = [];
  if (sortedExprs.length > 0) parts.push(`E:${sortedExprs.join(',')}`);
  if (sortedCmds.length > 0) parts.push(`L:${sortedCmds.join(',')}`);
  if (sortedNums.length > 0) parts.push(`N:${sortedNums.join(',')}`);
  if (sortedOps.length > 0) parts.push(`O:${sortedOps.join(',')}`);
  if (sortedVars.length > 0) parts.push(`V:${sortedVars.join(',')}`);

  const uniqueTokens = Array.from(
    new Set([...sortedExprs, ...sortedCmds, ...sortedNums, ...sortedOps, ...sortedVars])
  );

  return {
    signature: parts.join('|'),
    hasMathTokens: true,
    tokens: uniqueTokens,
  };
}

/**
 * Determines whether the incoming request must bypass the Q&A memory cache
 * and call Gemini fresh.
 */
export function shouldBypassCache(params: {
  message: string;
  conversationHistoryLength: number;
  hasImageAttachment: boolean;
  forceFresh?: boolean;
}): { bypass: boolean; reason?: string } {
  if (params.forceFresh) {
    return { bypass: true, reason: 'force_fresh' };
  }
  if (params.hasImageAttachment) {
    return { bypass: true, reason: 'image_attachment' };
  }

  const trimmed = String(params.message || '').trim();
  if (trimmed.length < 4) {
    return { bypass: true, reason: 'too_short' };
  }

  if (params.conversationHistoryLength > 0) {
    if (trimmed.length < 25) {
      return { bypass: true, reason: 'short_follow_up' };
    }
    const normalized = normalizeDigitsAndSymbols(trimmed)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه');
    for (const cue of FOLLOW_UP_CUES) {
      if (cue.test(normalized)) {
        return { bypass: true, reason: 'contextual_follow_up' };
      }
    }
  }

  return { bypass: false };
}

/**
 * Builds the deterministic SHA-256 canonical hash scoped by chapter/lesson/language
 * and exact math signature so identical questions match in O(1) Firestore lookup.
 */
export function buildCanonicalHash(params: {
  normalizedQuestion: string;
  mathSignature: string;
  chapterId?: string;
  lessonId?: string;
  language?: 'ar' | 'en';
}): string {
  const scope = [
    params.language || 'ar',
    params.chapterId || '_',
    params.lessonId || '_',
    params.normalizedQuestion,
    params.mathSignature || '_',
  ].join('::');
  return crypto.createHash('sha256').update(scope).digest('hex');
}

/**
 * Tokenizes normalized text into word tokens for storage & fast lexical similarity.
 */
export function tokenizeQuestion(normalizedText: string): string[] {
  const words = normalizedText
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
  return Array.from(new Set(words)).slice(0, 60);
}

function buildCharNgrams(text: string, n = 3): Map<string, number> {
  const compact = text.replace(/\s+/g, ' ').trim();
  const map = new Map<string, number>();
  if (compact.length < n) {
    if (compact) map.set(compact, 1);
    return map;
  }
  for (let i = 0; i <= compact.length - n; i++) {
    const gram = compact.slice(i, i + n);
    map.set(gram, (map.get(gram) || 0) + 1);
  }
  return map;
}

function cosineFromMaps(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const [k, va] of a.entries()) {
    magA += va * va;
    const vb = b.get(k);
    if (vb) dot += va * vb;
  }
  for (const vb of b.values()) {
    magB += vb * vb;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function cosineFromVectors(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/**
 * Computes semantic similarity in [0, 1] using embedding vectors when present,
 * falling back to deterministic Arabic word-overlap + character 3-gram cosine similarity.
 */
export function computeSemanticSimilarity(params: {
  normA: string;
  tokensA: string[];
  normB: string;
  tokensB: string[];
  embeddingA?: number[];
  embeddingB?: number[];
}): number {
  if (params.normA && params.normA === params.normB) return 1.0;

  if (
    Array.isArray(params.embeddingA) &&
    Array.isArray(params.embeddingB) &&
    params.embeddingA.length > 0 &&
    params.embeddingA.length === params.embeddingB.length
  ) {
    return cosineFromVectors(params.embeddingA, params.embeddingB);
  }

  const setA = new Set(params.tokensA);
  const setB = new Set(params.tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap += 1;
  }
  const dice = setA.size + setB.size > 0 ? (2 * overlap) / (setA.size + setB.size) : 0;
  const ngramCos = cosineFromMaps(buildCharNgrams(params.normA, 3), buildCharNgrams(params.normB, 3));

  return Number((0.45 * dice + 0.55 * ngramCos).toFixed(4));
}
