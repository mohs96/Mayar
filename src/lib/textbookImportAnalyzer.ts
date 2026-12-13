import type { Chapter, Unit, Lesson, Textbook } from '../types';

export interface ApprovedChapterBlueprint {
  chapterOrder: number;
  defaultChapterId: string;
  titleAr: string;
  titleEn: string;
  keywords: string[];
}

export interface ApprovedBookPreset {
  presetKey: string;
  title: string;
  countryId: string;
  countryLabel: string;
  systemId: string;
  systemLabel: string;
  stageId: string;
  stageLabel: string;
  gradeId: string;
  gradeLabel: string;
  branchId: string;
  branchLabel: string;
  subjectId: string;
  subjectLabel: string;
  editionNumber: string;
  editionLabel: string;
  publicationYear: number;
  hijriYear: string;
  academicYear: string;
  publisher: string;
  language: string;
  expectedChaptersCount: number;
  chapters: ApprovedChapterBlueprint[];
}

export const IRAQI_G12_SCI_MATH_ED13_PRESET: ApprovedBookPreset = {
  presetKey: 'iq-g12-sci-math-ed13-1447-2025',
  title: 'الرياضيات للصف السادس العلمي',
  countryId: 'iq',
  countryLabel: 'العراق (Iraq)',
  systemId: 'iq-public',
  systemLabel: 'التعليم العام (General Education)',
  stageId: 'iq-stage-preparatory',
  stageLabel: 'المرحلة الإعدادية (Preparatory)',
  gradeId: 'iq-grade-12',
  gradeLabel: 'السادس الإعدادي (Sixth)',
  branchId: 'iq-branch-scientific',
  branchLabel: 'الفرع العلمي (Scientific)',
  subjectId: 'iq-g12-sci-math',
  subjectLabel: 'الرياضيات (Mathematics)',
  editionNumber: '13',
  editionLabel: 'الطبعة الثالثة عشرة — 1447هـ / 2025م',
  publicationYear: 2025,
  hijriYear: '1447',
  academicYear: '2025-2026',
  publisher: 'وزارة التربية العراقية (Iraqi Ministry of Education)',
  language: 'ar',
  expectedChaptersCount: 6,
  chapters: [
    {
      chapterOrder: 1,
      defaultChapterId: 'ch-complex-numbers',
      titleAr: 'الفصل الأول: الأعداد المركبة',
      titleEn: 'Chapter 1: Complex Numbers',
      keywords: ['الأعداد المركبة', 'العدد المركب', 'الوحدة التخيلية', 'ديموافر', 'الصيغة القطبية', 'أرجاند', 'i^'],
    },
    {
      chapterOrder: 2,
      defaultChapterId: 'ch-conic-sections',
      titleAr: 'الفصل الثاني: القطوع المخروطية',
      titleEn: 'Chapter 2: Conic Sections',
      keywords: ['القطوع المخروطية', 'القطع المكافئ', 'القطع الناقص', 'القطع الزائد', 'البؤرة', 'الدليل', 'الاختلاف المركزي'],
    },
    {
      chapterOrder: 3,
      defaultChapterId: 'ch-differentiation',
      titleAr: 'الفصل الثالث: تطبيقات التفاضل',
      titleEn: 'Chapter 3: Applications of Differentiation',
      keywords: ['التفاضل', 'المشتقة', 'المعدلات المرتبطة', 'مبرهنة رول', 'القيمة المتوسطة', 'النهايات العظمى', 'نقط الانقلاب', 'التقريب'],
    },
    {
      chapterOrder: 4,
      defaultChapterId: 'ch-integration',
      titleAr: 'الفصل الرابع: التكامل',
      titleEn: 'Chapter 4: Integration',
      keywords: ['التكامل', 'الدالة المقابلة', 'التكامل المحدد', 'التكامل غير المحدد', 'اللوغاريتم الطبيعي', 'المساحة', 'الحجوم الدورانية'],
    },
    {
      chapterOrder: 5,
      defaultChapterId: 'ch-differential-eq',
      titleAr: 'الفصل الخامس: المعادلات التفاضلية الاعتيادية',
      titleEn: 'Chapter 5: Ordinary Differential Equations',
      keywords: ['المعادلات التفاضلية', 'رتبة المعادلة', 'درجة المعادلة', 'فصل المتغيرات', 'المعادلة المتجانسة', 'حل المعادلة التفاضلية'],
    },
    {
      chapterOrder: 6,
      defaultChapterId: 'ch-solid-geometry',
      titleAr: 'الفصل السادس: الهندسة الفضائية',
      titleEn: 'Chapter 6: Solid Geometry',
      keywords: ['الهندسة الفضائية', 'الهندسة المجسمة', 'الزاوية الزوجية', 'المستويان المتعامدان', 'الإسقاط العمودي', 'مبرهنة'],
    },
  ],
};

export interface AnalyzedChapterPageDraft {
  chapterSourceId: string;
  chapterOrder: number;
  pdfPageNumber: number;
  detectedPrintedPageNumber: number | null;
  printedPageNumber: number;
  printedPageNumberSource: 'detected' | 'offset' | 'manual';
  offsetMismatch: boolean;
  method: 'text' | 'ocr' | 'unreadable';
  extractedText: string;
  heading: string;
  summary: string;
  extractedFormulas: string[];
  detectedTopics: string[];
  hasGarbledMath: boolean;
  chapterId: string;
  unitId: string;
  lessonId: string;
  linkConfidence: number;
  linkReason?: string;
  warningMessage?: string;
  selectedForSave: boolean;
}

export interface ChapterSlotInput {
  id: string;
  chapterOrder: number;
  chapterTitle: string;
  chapterId: string;
  fileName?: string;
  fileSize?: number;
  fileHashSha256?: string;
  pdfUrl?: string;
  totalPdfPages: number;
  pdfPageOffset: number;
  detectedSuggestedOffset?: number | null;
  pages: AnalyzedChapterPageDraft[];
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  chapterOrder?: number;
  message: string;
  detail?: string;
}

export interface ChapterValidationSummary {
  chapterOrder: number;
  chapterTitle: string;
  chapterId: string;
  chapterExistsInFirestore: boolean;
  hasPdf: boolean;
  fileName?: string;
  fileHashShort?: string;
  totalPdfPages: number;
  pdfPageOffset: number;
  suggestedOffset: number | null;
  printedPageStart: number | null;
  printedPageEnd: number | null;
  textPagesCount: number;
  ocrPagesCount: number;
  unreadablePagesCount: number;
  garbledMathPagesCount: number;
  detectedPrintedNumbersCount: number;
  offsetMismatchCount: number;
  formulasCount: number;
  linkedUnitsCount: number;
  linkedLessonsCount: number;
  status: 'ready' | 'warning' | 'error' | 'missing_pdf';
}

export interface MultiChapterValidationReport {
  generatedAt: string;
  canCommitDraft: boolean;
  blockingErrors: ValidationIssue[];
  warnings: ValidationIssue[];
  chapterSummaries: ChapterValidationSummary[];
  stats: {
    expectedChaptersCount: number;
    attachedChaptersCount: number;
    missingChaptersCount: number;
    duplicateFilesCount: number;
    totalPdfPages: number;
    textPagesCount: number;
    ocrPagesCount: number;
    unreadablePagesCount: number;
    formulasCount: number;
    linkedUnitsCount: number;
    linkedLessonsCount: number;
    unlinkedPagesCount: number;
    printedPageOverlapCount: number;
    offsetConflictChaptersCount: number;
  };
}

export function arabicDigitsToAscii(input: string): string {
  return String(input || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

export function normalizeArabicText(text: string): string {
  return arabicDigitsToAscii(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

class IncrementalSha256 {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private block = new Uint8Array(64);
  private blockLen = 0;
  private totalBytes = 0;
  private w = new Uint32Array(64);

  update(chunk: Uint8Array) {
    let offset = 0;
    this.totalBytes += chunk.length;

    while (offset < chunk.length) {
      const space = 64 - this.blockLen;
      const take = Math.min(space, chunk.length - offset);
      this.block.set(chunk.subarray(offset, offset + take), this.blockLen);
      this.blockLen += take;
      offset += take;
      if (this.blockLen === 64) {
        this.compress(this.block);
        this.blockLen = 0;
      }
    }
  }

  private compress(blk: Uint8Array) {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = i * 4;
      w[i] = ((blk[j] << 24) | (blk[j + 1] << 16) | (blk[j + 2] << 8) | blk[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = this.h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.h[0] = (this.h[0] + a) >>> 0;
    this.h[1] = (this.h[1] + b) >>> 0;
    this.h[2] = (this.h[2] + c) >>> 0;
    this.h[3] = (this.h[3] + d) >>> 0;
    this.h[4] = (this.h[4] + e) >>> 0;
    this.h[5] = (this.h[5] + f) >>> 0;
    this.h[6] = (this.h[6] + g) >>> 0;
    this.h[7] = (this.h[7] + h) >>> 0;
  }

  digestHex(): string {
    const bitLen = this.totalBytes * 8;
    const padLen = this.blockLen < 56 ? 56 - this.blockLen : 120 - this.blockLen;
    const pad = new Uint8Array(padLen + 8);
    pad[0] = 0x80;
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    const end = pad.length;
    pad[end - 8] = (hi >>> 24) & 0xff;
    pad[end - 7] = (hi >>> 16) & 0xff;
    pad[end - 6] = (hi >>> 8) & 0xff;
    pad[end - 5] = hi & 0xff;
    pad[end - 4] = (lo >>> 24) & 0xff;
    pad[end - 3] = (lo >>> 16) & 0xff;
    pad[end - 2] = (lo >>> 8) & 0xff;
    pad[end - 1] = lo & 0xff;

    let offset = 0;
    while (offset < pad.length) {
      const space = 64 - this.blockLen;
      const take = Math.min(space, pad.length - offset);
      this.block.set(pad.subarray(offset, offset + take), this.blockLen);
      this.blockLen += take;
      offset += take;
      if (this.blockLen === 64) {
        this.compress(this.block);
        this.blockLen = 0;
      }
    }

    return Array.from(this.h)
      .map((val) => val.toString(16).padStart(8, '0'))
      .join('');
  }
}

export async function computeBufferSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && cryptoObj.subtle) {
    const cleanCopy = new Uint8Array(bytes.byteLength);
    cleanCopy.set(bytes);
    const digest = await cryptoObj.subtle.digest('SHA-256', cleanCopy);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const hasher = new IncrementalSha256();
  hasher.update(bytes);
  return hasher.digestHex();
}

export async function computeBlobSha256Hex(blob: Blob): Promise<string> {
  if (blob.size <= 64 * 1024 * 1024) {
    const ab = await blob.arrayBuffer();
    return computeBufferSha256Hex(ab);
  }
  const hasher = new IncrementalSha256();
  const CHUNK_SIZE = 4 * 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
    const slice = await blob.slice(offset, Math.min(blob.size, offset + CHUNK_SIZE)).arrayBuffer();
    hasher.update(new Uint8Array(slice));
  }
  return hasher.digestHex();
}

/**
 * Inspects header/footer text of an extracted PDF page to detect the printed book page number.
 * Does NOT blindly trust a book-wide offset across different chapter PDFs.
 */
export function detectPrintedPageNumberFromText(
  rawText: string,
  pdfPageNumber: number
): { detectedPrintedPageNumber: number | null; confidence: number; reason?: string } {
  const normalized = arabicDigitsToAscii(rawText || '').replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return { detectedPrintedPageNumber: null, confidence: 0, reason: 'نص فارغ' };
  }

  // 1. Explicit Arabic/English page labels anywhere near start/end
  const explicitMatch =
    normalized.match(/(?:صفحة|صـ?|page|p\.)\s*[:\-]?\s*(\d{1,3})\b/i) ||
    normalized.match(/\b(\d{1,3})\s*(?:من|\/)\s*\d{1,3}\b/);
  if (explicitMatch) {
    const val = Number(explicitMatch[1]);
    if (val >= 1 && val <= 600) {
      return { detectedPrintedPageNumber: val, confidence: 0.95, reason: 'تطابق صريح لكلمة صفحة/ص' };
    }
  }

  // 2. Check leading and trailing edge windows (where PDF headers/footers appear in PDF.js item order)
  const head = normalized.slice(0, 80);
  const tail = normalized.slice(Math.max(0, normalized.length - 80));

  const extractEdgeCandidate = (segment: string): number | null => {
    // Exclude years (14xx, 19xx, 20xx), question numbers (س1, مثال 2, تمرين 3), or chapter markers
    const cleaned = segment
      .replace(/(?:سؤال|س|مثال|تمرين|نشاط|فصل|الفصل|ط|طبعة|عام|سنة)\s*[-:.]?\s*\d+/gi, ' ')
      .replace(/\b(?:14\d{2}|19\d{2}|20\d{2})\b/g, ' ');
    const tokens = cleaned.match(/(?:^|\s)(\d{1,3})(?=\s|$)/g);
    if (!tokens || tokens.length === 0) return null;
    for (const tok of tokens) {
      const n = Number(tok.trim());
      if (n >= 1 && n <= 500) return n;
    }
    return null;
  };

  // Prefer trailing edge (bottom of page footer) or leading edge (top header)
  const tailNum = extractEdgeCandidate(tail);
  const headNum = extractEdgeCandidate(head);

  if (tailNum !== null && headNum !== null && tailNum === headNum) {
    return { detectedPrintedPageNumber: tailNum, confidence: 0.9, reason: 'تطابق رقم الرأس والتذييل' };
  }
  if (tailNum !== null) {
    return {
      detectedPrintedPageNumber: tailNum,
      confidence: tailNum >= pdfPageNumber ? 0.8 : 0.72,
      reason: 'رقم معزول في تذييل الصفحة',
    };
  }
  if (headNum !== null) {
    return {
      detectedPrintedPageNumber: headNum,
      confidence: 0.7,
      reason: 'رقم معزول في أعلى الصفحة',
    };
  }

  return { detectedPrintedPageNumber: null, confidence: 0, reason: 'لم يُرصد رقم مطبوع واضح في الهامش' };
}

export function estimateChapterOffset(
  pages: Array<{ pdfPageNumber: number; detectedPrintedPageNumber: number | null }>
): { suggestedOffset: number | null; agreementCount: number; totalDetected: number } {
  const diffs = new Map<number, number>();
  let totalDetected = 0;

  for (const p of pages) {
    if (p.detectedPrintedPageNumber !== null && Number.isFinite(p.detectedPrintedPageNumber)) {
      totalDetected++;
      const diff = p.detectedPrintedPageNumber - p.pdfPageNumber;
      diffs.set(diff, (diffs.get(diff) || 0) + 1);
    }
  }

  if (diffs.size === 0) {
    return { suggestedOffset: null, agreementCount: 0, totalDetected: 0 };
  }

  let bestDiff = 0;
  let bestCount = 0;
  for (const [diff, count] of diffs.entries()) {
    if (count > bestCount) {
      bestDiff = diff;
      bestCount = count;
    }
  }

  return { suggestedOffset: bestDiff, agreementCount: bestCount, totalDetected };
}

export function hasGarbledMathOrFontEncoding(rawText: string): boolean {
  const text = String(rawText || '').trim();
  if (!text) return false;

  const replacementChars = (text.match(/\uFFFD/g) || []).length;
  const puaChars = (text.match(/[\uE000-\uF8FF]/g) || []).length;
  if (replacementChars >= 2 || puaChars >= 3) return true;

  // Detect Arabic PDFs with reversed/isolated presentation glyph chaos or empty math placeholders
  const brokenSequence = (text.match(/[؟?]{3,}/g) || []).length;
  if (brokenSequence >= 2) return true;

  return false;
}

export function extractHeadingAndFormulas(
  rawText: string,
  fallbackTitle: string
): { heading: string; formulas: string[]; topics: string[] } {
  const text = arabicDigitsToAscii(rawText || '').trim();
  if (!text) {
    return { heading: fallbackTitle, formulas: [], topics: [] };
  }

  // Extract heading from common Iraqi curriculum section patterns
  const lines = text
    .split(/[\n\r]+|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const headingPattern = /(?:الفصل|الموضوع|الدرس|مبرهنة|نتيجة|تعريف|مثال|تمارين|قاعدة|القطع|التكامل|التفاضل|المعادلة|الأعداد المركبة)/;
  const matchedHeading = lines.find((l) => headingPattern.test(l) && l.length <= 120);
  const heading = (matchedHeading || lines[0] || fallbackTitle).slice(0, 110);

  // Extract LaTeX blocks ($...$, $$...$$) and inline algebraic/calculus equations
  const formulasSet = new Set<string>();
  const latexMatches = text.match(/\$\$[^$]+\$\$|\$[^$]+\$/g) || [];
  for (const m of latexMatches) {
    const clean = m.trim();
    if (clean.length >= 3 && clean.length <= 180) formulasSet.add(clean);
  }

  const mathExprRegex =
    /(?:[a-zA-Z]\s*\(\s*[a-zA-Z]\s*\)|dy\s*\/\s*dx|d[y²]\s*\/\s*dx²?|∫[^\n]{1,60}|lim[^\n]{1,50}|[a-zA-Z0-9()^+\-*/√]+\s*=\s*[a-zA-Z0-9()^+\-*/√.\s]{1,50})/g;
  const exprMatches = text.match(mathExprRegex) || [];
  for (const expr of exprMatches) {
    const clean = expr.replace(/\s+/g, ' ').trim();
    if (clean.length >= 4 && clean.length <= 140 && /[=∫√^/]/.test(clean)) {
      formulasSet.add(clean);
    }
  }

  // Extract curriculum topics
  const topicKeywords = [
    'الأعداد المركبة', 'الوحدة التخيلية', 'الصيغة القطبية', 'مبرهنة ديموافر', 'الجذور التكعيبية',
    'القطع المكافئ', 'القطع الناقص', 'القطع الزائد', 'المعدلات المرتبطة بالزمن',
    'مبرهنة رول', 'مبرهنة القيمة المتوسطة', 'التقريب', 'النهايات العظمى والصغرى',
    'التكامل غير المحدد', 'التكامل المحدد', 'اللوغاريتم الطبيعي', 'المساحات', 'الحجوم الدورانية',
    'المعادلات التفاضلية', 'فصل المتغيرات', 'الهندسة الفضائية', 'الزاوية الزوجية'
  ];
  const normPage = normalizeArabicText(text);
  const topics = topicKeywords.filter((kw) => normPage.includes(normalizeArabicText(kw)));

  return {
    heading,
    formulas: Array.from(formulasSet).slice(0, 12),
    topics: topics.slice(0, 8),
  };
}

export function autoLinkPageToCurriculum(params: {
  text: string;
  heading: string;
  printedPageNumber: number;
  assignedChapterId?: string;
  chapterBlueprint?: ApprovedChapterBlueprint;
  chapters: Chapter[];
  units?: Unit[];
  lessons: Lesson[];
}): {
  chapterId: string;
  unitId: string;
  lessonId: string;
  confidence: number;
  reason: string;
} {
  const normText = normalizeArabicText(`${params.heading} ${params.text.slice(0, 1400)}`);

  // 1. Resolve chapter
  let resolvedChapterId = params.assignedChapterId || '';
  if (!resolvedChapterId && params.chapterBlueprint) {
    const byId = params.chapters.find((c) => c.id === params.chapterBlueprint!.defaultChapterId);
    if (byId) resolvedChapterId = byId.id;
  }
  if (!resolvedChapterId) {
    let bestChScore = 0;
    for (const ch of params.chapters) {
      const chNorm = normalizeArabicText(ch.title);
      const tokens = chNorm.split(' ').filter((t) => t.length >= 3);
      const hits = tokens.filter((t) => normText.includes(t)).length;
      if (hits > bestChScore) {
        bestChScore = hits;
        resolvedChapterId = ch.id;
      }
    }
  }

  // 2. Match lesson strictly within resolved chapter when sufficient evidence exists
  const candidateLessons = params.lessons.filter(
    (l) => !resolvedChapterId || l.chapterId === resolvedChapterId
  );

  let bestLessonId = '';
  let bestLessonUnitId = '';
  let bestScore = 0;
  let bestReason = 'لا توجد دروس كافية مطابقة في قاعدة البيانات';

  for (const lesson of candidateLessons) {
    let score = 0;
    const reasons: string[] = [];

    // Page range match if defined on the lesson
    if (
      lesson.textbookPageStart &&
      lesson.textbookPageEnd &&
      params.printedPageNumber >= lesson.textbookPageStart &&
      params.printedPageNumber <= lesson.textbookPageEnd
    ) {
      score += 0.6;
      reasons.push(`نطاق صفحات الدرس (${lesson.textbookPageStart}-${lesson.textbookPageEnd})`);
    }

    const lessonTokens = normalizeArabicText(lesson.title)
      .split(' ')
      .filter((t) => t.length >= 3 && !['الدرس', 'الوحدة', 'والعمليات', 'الحسابية'].includes(t));
    const matchedTokens = lessonTokens.filter((t) => normText.includes(t));
    if (lessonTokens.length > 0 && matchedTokens.length > 0) {
      const ratio = matchedTokens.length / lessonTokens.length;
      score += ratio * 0.55;
      reasons.push(`تطابق كلمات العنوان (${matchedTokens.slice(0, 3).join('، ')})`);
    }

    if (score > bestScore) {
      bestScore = score;
      bestLessonId = lesson.id;
      bestLessonUnitId = lesson.unitId || '';
      bestReason = reasons.join(' + ');
    }
  }

  // Only assign lessonId when evidence is genuinely sufficient (>= 0.4)
  if (bestScore < 0.4) {
    bestLessonId = '';
    bestLessonUnitId = '';
    bestReason = candidateLessons.length === 0
      ? 'لا توجد دروس مسجلة لهذا الفصل في Firestore بعد — تم الربط بالفصل فقط'
      : 'الأدلة النصية غير كافية لاختيار درس محدد تلقائياً';
  }

  // 3. Resolve unitId (from matched lesson or by matching Unit titles within resolvedChapterId)
  let resolvedUnitId = bestLessonUnitId;
  const candidateUnits = (params.units || []).filter(
    (u) => !resolvedChapterId || u.chapterId === resolvedChapterId
  );

  if (!resolvedUnitId && candidateUnits.length > 0) {
    let bestUnitScore = 0;
    let matchedUnitTitle = '';
    for (const unit of candidateUnits) {
      const unitTokens = normalizeArabicText(unit.title)
        .split(' ')
        .filter((t) => t.length >= 3 && !['الوحدة', 'الاولى', 'الثانية', 'الثالثة'].includes(t));
      const matched = unitTokens.filter((t) => normText.includes(t));
      if (unitTokens.length > 0 && matched.length > 0) {
        const uScore = matched.length / unitTokens.length;
        if (uScore > bestUnitScore) {
          bestUnitScore = uScore;
          resolvedUnitId = unit.id;
          matchedUnitTitle = unit.title;
        }
      }
    }
    if (bestUnitScore < 0.35) {
      resolvedUnitId = '';
    } else if (resolvedUnitId && matchedUnitTitle) {
      bestReason = bestLessonId
        ? bestReason
        : `تطابق مع الوحدة (${matchedUnitTitle})`;
      bestScore = Math.max(bestScore, Number((bestUnitScore * 0.5).toFixed(2)));
    }
  }

  return {
    chapterId: resolvedChapterId,
    unitId: resolvedUnitId,
    lessonId: bestLessonId,
    confidence: Math.min(1, Number(bestScore.toFixed(2))),
    reason: bestReason,
  };
}

export function validateMultiChapterImportPlan(params: {
  bookTitle: string;
  subjectId: string;
  gradeId: string;
  editionNumber?: string;
  publicationYear?: number;
  hijriYear?: string | number;
  publisher?: string;
  expectedChaptersCount: number;
  slots: ChapterSlotInput[];
  existingChapters: Chapter[];
  existingTextbooks: Textbook[];
  editingTextbookId?: string;
}): MultiChapterValidationReport {
  const blockingErrors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const expected = Math.max(1, params.expectedChaptersCount || 6);

  if (!params.bookTitle.trim()) {
    blockingErrors.push({
      code: 'MISSING_BOOK_TITLE',
      severity: 'error',
      message: 'عنوان الكتاب المنهجي مطلوب.',
    });
  }
  if (!params.subjectId || !params.gradeId) {
    blockingErrors.push({
      code: 'MISSING_HIERARCHY',
      severity: 'error',
      message: 'يجب ربط الكتاب بالصف والمادة الدراسية في التسلسل الهرمي.',
    });
  }

  // Check duplicate textbook edition in Firestore
  const duplicateBook = params.existingTextbooks.find((tb) => {
    if (params.editingTextbookId && tb.id === params.editingTextbookId) return false;
    const sameSubject = tb.subjectId === params.subjectId && tb.gradeId === params.gradeId;
    const sameEdition =
      (params.editionNumber && tb.editionNumber === params.editionNumber) ||
      (params.editionNumber && tb.edition?.includes(params.editionNumber));
    return sameSubject && sameEdition;
  });
  if (duplicateBook) {
    warnings.push({
      code: 'EXISTING_BOOK_EDITION_MATCH',
      severity: 'warning',
      message: `توجد نسخة مسجلة مسبقاً لنفس المادة والطبعة (${duplicateBook.title}) — تأكد من عدم التكرار أو التحديث على نفس السجل.`,
    });
  }

  // Check chapter order sequence 1..expected
  const orderCounts = new Map<number, number>();
  for (const slot of params.slots) {
    orderCounts.set(slot.chapterOrder, (orderCounts.get(slot.chapterOrder) || 0) + 1);
  }
  for (const [ord, cnt] of orderCounts.entries()) {
    if (cnt > 1) {
      blockingErrors.push({
        code: 'DUPLICATE_CHAPTER_ORDER',
        severity: 'error',
        chapterOrder: ord,
        message: `تكرار رقم الفصل (${ord}) أكثر من مرة في خطة الاستيراد.`,
      });
    }
  }
  for (let ord = 1; ord <= expected; ord++) {
    const slot = params.slots.find((s) => s.chapterOrder === ord);
    if (!slot) {
      blockingErrors.push({
        code: 'MISSING_CHAPTER_SLOT',
        severity: 'error',
        chapterOrder: ord,
        message: `الفصل رقم ${ord} مفقود من تسلسل الفصول (1..${expected}).`,
      });
    }
  }

  // Check duplicate PDF files via SHA-256 hash or (normalized name + exact byte size)
  const seenHashes = new Map<string, number>();
  const seenNameSize = new Map<string, number>();
  let duplicateFilesCount = 0;

  for (const slot of params.slots) {
    const hasFile = Boolean(slot.fileName || slot.pdfUrl || slot.fileHashSha256);
    if (!hasFile) continue;

    if (slot.fileHashSha256) {
      if (seenHashes.has(slot.fileHashSha256)) {
        duplicateFilesCount++;
        const firstOrder = seenHashes.get(slot.fileHashSha256)!;
        blockingErrors.push({
          code: 'DUPLICATE_PDF_HASH',
          severity: 'error',
          chapterOrder: slot.chapterOrder,
          message: `ملف PDF للفصل ${slot.chapterOrder} (${slot.fileName || ''}) مطابق تماماً (SHA-256) لملف الفصل ${firstOrder}!`,
          detail: `SHA-256: ${slot.fileHashSha256.slice(0, 16)}...`,
        });
      } else {
        seenHashes.set(slot.fileHashSha256, slot.chapterOrder);
      }
    } else if (slot.fileName && slot.fileSize) {
      const key = `${slot.fileName.trim().toLowerCase()}__${slot.fileSize}`;
      if (seenNameSize.has(key)) {
        duplicateFilesCount++;
        const firstOrder = seenNameSize.get(key)!;
        blockingErrors.push({
          code: 'DUPLICATE_PDF_FILE_METADATA',
          severity: 'error',
          chapterOrder: slot.chapterOrder,
          message: `ملف PDF للفصل ${slot.chapterOrder} يطابق بالاسم والحجم ملف الفصل ${firstOrder}.`,
        });
      } else {
        seenNameSize.set(key, slot.chapterOrder);
      }
    }
  }

  // Build chapter summaries + inspect offsets & page ranges independently per chapter
  const chapterIdSet = new Set(params.existingChapters.map((c) => c.id));
  const chapterSummaries: ChapterValidationSummary[] = [];
  let attachedChaptersCount = 0;
  let missingChaptersCount = 0;
  let totalPdfPages = 0;
  let textPagesCount = 0;
  let ocrPagesCount = 0;
  let unreadablePagesCount = 0;
  let formulasCount = 0;
  let linkedUnitsCount = 0;
  let linkedLessonsCount = 0;
  let unlinkedPagesCount = 0;
  let offsetConflictChaptersCount = 0;

  const sortedSlots = [...params.slots].sort((a, b) => a.chapterOrder - b.chapterOrder);

  for (const slot of sortedSlots) {
    const hasPdf = Boolean(slot.fileName || slot.pdfUrl || slot.pages.length > 0);
    const existsInDb = Boolean(slot.chapterId && chapterIdSet.has(slot.chapterId));
    if (hasPdf) attachedChaptersCount++;
    else missingChaptersCount++;

    if (!existsInDb) {
      warnings.push({
        code: 'CHAPTER_MISSING_IN_FIRESTORE',
        severity: 'warning',
        chapterOrder: slot.chapterOrder,
        message: `الفصل ${slot.chapterOrder} (${slot.chapterTitle}) غير موجود بعد في مجموعة chapters في Firestore.`,
        detail: `المعرّف المقترح: ${slot.chapterId || 'غير محدد'} — يلزم إنشاؤه عند الموافقة على الترحيل.`,
      });
    }

    if (!hasPdf) {
      warnings.push({
        code: 'CHAPTER_PDF_NOT_ATTACHED',
        severity: 'warning',
        chapterOrder: slot.chapterOrder,
        message: `لم يتم إرفاق ملف PDF للفصل ${slot.chapterOrder} (${slot.chapterTitle}) بعد.`,
      });
    }

    const pages = slot.pages || [];
    const chTextCount = pages.filter((p) => p.method === 'text').length;
    const chOcrCount = pages.filter((p) => p.method === 'ocr').length;
    const chUnreadableCount = pages.filter((p) => p.method === 'unreadable').length;
    const chGarbledCount = pages.filter((p) => p.hasGarbledMath).length;
    const chDetectedCount = pages.filter((p) => p.detectedPrintedPageNumber !== null).length;
    const chMismatchCount = pages.filter((p) => p.offsetMismatch).length;
    const chFormulasCount = pages.reduce((acc, p) => acc + p.extractedFormulas.length, 0);
    const chLinkedUnits = pages.filter((p) => Boolean(p.unitId)).length;
    const chLinkedLessons = pages.filter((p) => Boolean(p.lessonId)).length;

    const offsetEst = estimateChapterOffset(pages);
    const suggestedOffset = offsetEst.suggestedOffset;
    if (
      suggestedOffset !== null &&
      offsetEst.agreementCount >= 2 &&
      suggestedOffset !== slot.pdfPageOffset
    ) {
      offsetConflictChaptersCount++;
      warnings.push({
        code: 'CHAPTER_OFFSET_CONFLICT',
        severity: 'warning',
        chapterOrder: slot.chapterOrder,
        message: `إزاحة الترقيم للفصل ${slot.chapterOrder} الحالية (${slot.pdfPageOffset}) تختلف عن المكتشفة من أرقام الصفحات المطبوعة (${suggestedOffset > 0 ? '+' : ''}${suggestedOffset}).`,
        detail: `توافق ${offsetEst.agreementCount} من أصل ${offsetEst.totalDetected} صفحة مكتشفة داخل ملف الفصل ${slot.chapterOrder}.`,
      });
    }

    if (chGarbledCount > 0) {
      warnings.push({
        code: 'GARBLED_MATH_DETECTED',
        severity: 'warning',
        chapterOrder: slot.chapterOrder,
        message: `رُصدت رموز رياضية غير سليمة في ${chGarbledCount} صفحة من الفصل ${slot.chapterOrder} — يُنصح بتفعيل OCR البصري لها.`,
      });
    }

    if (chUnreadableCount > 0) {
      warnings.push({
        code: 'UNREADABLE_PAGES',
        severity: 'warning',
        chapterOrder: slot.chapterOrder,
        message: `يحتوي الفصل ${slot.chapterOrder} على ${chUnreadableCount} صفحة مصوّرة أو فارغة لم تُقرأ تلقائياً وتحتاج مراجعة.`,
      });
    }

    if (hasPdf && slot.totalPdfPages > 0 && chTextCount + chOcrCount === 0 && pages.length > 0) {
      blockingErrors.push({
        code: 'CHAPTER_ZERO_INDEXED_PAGES',
        severity: 'error',
        chapterOrder: slot.chapterOrder,
        message: `فشل استخراج أي نص صالح من جميع صفحات الفصل ${slot.chapterOrder}.`,
      });
    }

    const printedNums = pages.map((p) => p.printedPageNumber).filter((n) => Number.isFinite(n) && n > 0);
    const printedStart = printedNums.length > 0 ? Math.min(...printedNums) : null;
    const printedEnd = printedNums.length > 0 ? Math.max(...printedNums) : null;

    totalPdfPages += slot.totalPdfPages || pages.length;
    textPagesCount += chTextCount;
    ocrPagesCount += chOcrCount;
    unreadablePagesCount += chUnreadableCount;
    formulasCount += chFormulasCount;
    linkedUnitsCount += chLinkedUnits;
    linkedLessonsCount += chLinkedLessons;
    unlinkedPagesCount += pages.filter((p) => !p.lessonId).length;

    let chStatus: ChapterValidationSummary['status'] = 'ready';
    if (!hasPdf) chStatus = 'missing_pdf';
    else if (blockingErrors.some((e) => e.chapterOrder === slot.chapterOrder)) chStatus = 'error';
    else if (!existsInDb || chUnreadableCount > 0 || chMismatchCount > 0 || chGarbledCount > 0) chStatus = 'warning';

    chapterSummaries.push({
      chapterOrder: slot.chapterOrder,
      chapterTitle: slot.chapterTitle,
      chapterId: slot.chapterId,
      chapterExistsInFirestore: existsInDb,
      hasPdf,
      fileName: slot.fileName,
      fileHashShort: slot.fileHashSha256 ? slot.fileHashSha256.slice(0, 12) : undefined,
      totalPdfPages: slot.totalPdfPages || pages.length,
      pdfPageOffset: slot.pdfPageOffset,
      suggestedOffset,
      printedPageStart: printedStart,
      printedPageEnd: printedEnd,
      textPagesCount: chTextCount,
      ocrPagesCount: chOcrCount,
      unreadablePagesCount: chUnreadableCount,
      garbledMathPagesCount: chGarbledCount,
      detectedPrintedNumbersCount: chDetectedCount,
      offsetMismatchCount: chMismatchCount,
      formulasCount: chFormulasCount,
      linkedUnitsCount: chLinkedUnits,
      linkedLessonsCount: chLinkedLessons,
      status: chStatus,
    });
  }

  // Cross-chapter printed page range collision check
  let printedPageOverlapCount = 0;
  for (let i = 0; i < chapterSummaries.length; i++) {
    const a = chapterSummaries[i];
    if (a.printedPageStart === null || a.printedPageEnd === null) continue;
    for (let j = i + 1; j < chapterSummaries.length; j++) {
      const b = chapterSummaries[j];
      if (b.printedPageStart === null || b.printedPageEnd === null) continue;
      const overlaps = a.printedPageStart <= b.printedPageEnd && b.printedPageStart <= a.printedPageEnd;
      if (overlaps) {
        printedPageOverlapCount++;
        warnings.push({
          code: 'PRINTED_PAGE_RANGE_OVERLAP',
          severity: 'warning',
          chapterOrder: b.chapterOrder,
          message: `تداخل في ترقيم الصفحات المطبوعة بين الفصل ${a.chapterOrder} (${a.printedPageStart}-${a.printedPageEnd}) والفصل ${b.chapterOrder} (${b.printedPageStart}-${b.printedPageEnd}) — راجع pdfPageOffset لكل فصل بشكل مستقل.`,
        });
      }
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    canCommitDraft: blockingErrors.length === 0 && attachedChaptersCount > 0,
    blockingErrors,
    warnings,
    chapterSummaries,
    stats: {
      expectedChaptersCount: expected,
      attachedChaptersCount,
      missingChaptersCount,
      duplicateFilesCount,
      totalPdfPages,
      textPagesCount,
      ocrPagesCount,
      unreadablePagesCount,
      formulasCount,
      linkedUnitsCount,
      linkedLessonsCount,
      unlinkedPagesCount,
      printedPageOverlapCount,
      offsetConflictChaptersCount,
    },
  };
}
