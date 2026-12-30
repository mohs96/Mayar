import zlib from 'node:zlib';

export type SupportedDocumentFormat = 'pdf' | 'docx';

export interface ExtractedDocumentPage {
  pageNumber: number;
  text: string;
}

export interface DocumentExtractionResult {
  format: SupportedDocumentFormat;
  text: string;
  pageCount: number;
  pages: ExtractedDocumentPage[];
  isEmptyText: boolean;
}

export type DocumentExtractionErrorCode =
  | 'AI_DOC_LEGACY_UNSUPPORTED'
  | 'AI_PDF_SCANNED_NO_TEXT'
  | 'AI_DOCUMENT_INVALID'
  | 'AI_DOCUMENT_TOO_LARGE'
  | 'AI_DOCUMENT_UNSUPPORTED_FORMAT';

export class DocumentExtractionError extends Error {
  public readonly code: DocumentExtractionErrorCode;
  public readonly status: number;
  public readonly detail: string;

  constructor(params: {
    code: DocumentExtractionErrorCode;
    status: number;
    message: string;
    detail: string;
  }) {
    super(params.message);
    this.name = 'DocumentExtractionError';
    this.code = params.code;
    this.status = params.status;
    this.detail = params.detail;
  }

  toJSONPayload() {
    return {
      ok: false as const,
      code: this.code,
      error: this.message,
      detail: this.detail,
    };
  }
}

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const LEGACY_DOC_MIME_TYPE = 'application/msword';
export const PDF_MIME_TYPE = 'application/pdf';

export const DEFAULT_MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const DEFAULT_MAX_EXTRACTED_TEXT_CHARS = 90_000;
export const MIN_MEANINGFUL_TEXT_CHARS = 20;

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_ENTRY_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_UNZIPPED_XML_BYTES = 20 * 1024 * 1024;

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PDF_MAGIC = Buffer.from('%PDF', 'ascii');
const ZIP_LOCAL_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_MAGIC = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ZIP_SPANNED_MAGIC = Buffer.from([0x50, 0x4b, 0x07, 0x08]);

export function createScannedPdfError(): DocumentExtractionError {
  return new DocumentExtractionError({
    code: 'AI_PDF_SCANNED_NO_TEXT',
    status: 422,
    message:
      'هذا ملف PDF مصوّر (صفحات بدون نص قابل للنسخ). يرجى رفع ملف PDF نصي أو ملف Word (.docx)، أو لصق النص مباشرة.',
    detail: 'PDF contains no extractable text layer and no vision model is configured.',
  });
}

export function createLegacyDocError(): DocumentExtractionError {
  return new DocumentExtractionError({
    code: 'AI_DOC_LEGACY_UNSUPPORTED',
    status: 422,
    message:
      'صيغة Word القديمة (.doc) غير مدعومة؛ يرجى حفظ الملف بصيغة .docx أو .pdf ثم إعادة الرفع.',
    detail: 'Legacy binary .doc format is unsupported; please save as .docx.',
  });
}

export function stripDocumentDataUrlPrefix(raw: string): string {
  const s = String(raw || '').trim();
  const idx = s.indexOf('base64,');
  if (idx >= 0) return s.slice(idx + 7).replace(/\s+/g, '');
  return s.replace(/\s+/g, '');
}

export function base64ToDocumentBuffer(base64Data: string, maxBytes = DEFAULT_MAX_DOCUMENT_BYTES): Buffer {
  const clean = stripDocumentDataUrlPrefix(base64Data);
  if (!clean) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'محتوى الملف المرفق فارغ أو غير صالح.',
      detail: 'Empty base64 document payload.',
    });
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const estBytes = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  if (estBytes > maxBytes) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_TOO_LARGE',
      status: 413,
      message: `حجم الملف المرفق يتجاوز الحد الأقصى المسموح (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      detail: `Estimated document size ${estBytes} bytes exceeds limit ${maxBytes} bytes.`,
    });
  }
  return Buffer.from(clean, 'base64');
}

function getFileExtension(filename?: string): string {
  const s = String(filename || '').trim().toLowerCase();
  const dot = s.lastIndexOf('.');
  return dot >= 0 ? s.slice(dot) : '';
}

export function isLegacyDocMimeOrName(mimeType?: string, filename?: string): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  const ext = getFileExtension(filename);
  return mime === LEGACY_DOC_MIME_TYPE || mime === 'application/x-msword' || ext === '.doc';
}

export function isDocxMimeOrName(mimeType?: string, filename?: string): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  const ext = getFileExtension(filename);
  return mime === DOCX_MIME_TYPE || ext === '.docx';
}

export function isPdfMimeOrName(mimeType?: string, filename?: string): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  const ext = getFileExtension(filename);
  return mime === PDF_MIME_TYPE || mime === 'application/x-pdf' || ext === '.pdf';
}

export function hasOle2Header(buffer: Buffer): boolean {
  return buffer.length >= OLE2_MAGIC.length && buffer.subarray(0, OLE2_MAGIC.length).equals(OLE2_MAGIC);
}

export function hasPdfHeader(buffer: Buffer): boolean {
  // PDF spec allows header within the first 1024 bytes
  const head = buffer.subarray(0, Math.min(buffer.length, 1024));
  return head.indexOf(PDF_MAGIC) >= 0;
}

export function hasZipHeader(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  const head = buffer.subarray(0, 4);
  return head.equals(ZIP_LOCAL_MAGIC) || head.equals(ZIP_EMPTY_MAGIC) || head.equals(ZIP_SPANNED_MAGIC);
}

export function normalizeExtractedText(raw: string, maxChars = DEFAULT_MAX_EXTRACTED_TEXT_CHARS): string {
  const cleaned = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.length > maxChars) {
    return cleaned.slice(0, maxChars).trim();
  }
  return cleaned;
}

export function isMeaningfulText(text: string): boolean {
  const nonWs = String(text || '').replace(/\s+/g, '');
  return nonWs.length >= MIN_MEANINGFUL_TEXT_CHARS;
}

/**
 * Decodes standard XML entities and numeric character references safely (no HTML eval).
 */
function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Converts OOXML `word/document.xml` (and optional footnotes/headers) into clean UTF-8 text,
 * preserving Arabic paragraphs, headings, line breaks, and table rows/cells (` | `).
 */
function extractTextFromWordXml(xml: string): string {
  if (!xml) return '';

  const textifyInline = (fragment: string): string => {
    const withBreaks = fragment
      .replace(/<w:tab(?:\s[^>]*)?\/>/gi, '\t')
      .replace(/<w:(?:br|cr)(?:\s[^>]*)?\/>/gi, '\n')
      .replace(/<w:noBreakHyphen(?:\s[^>]*)?\/>/gi, '-');

    const parts: string[] = [];
    const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<m:t(?:\s[^>]*)?>([\s\S]*?)<\/m:t>|\n|\t/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(withBreaks)) !== null) {
      if (m[0] === '\n') {
        parts.push('\n');
      } else if (m[0] === '\t') {
        parts.push('\t');
      } else if (typeof m[1] === 'string') {
        parts.push(decodeXmlEntities(m[1]));
      } else if (typeof m[2] === 'string') {
        parts.push(decodeXmlEntities(m[2]));
      }
    }
    return parts.join('').replace(/[ \t]+/g, ' ').trim();
  };

  // Replace tables with line-by-line `cell1 | cell2` blocks first, leaving markers so order is preserved.
  const blocks: string[] = [];
  const tableTokenPrefix = '__MIYAR_DOCX_TBL_';
  const tables: string[] = [];

  const withoutTables = xml.replace(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/gi, (_tblMatch, tblBody: string) => {
    const rowLines: string[] = [];
    const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(tblBody)) !== null) {
      const cells: string[] = [];
      const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        const pLines: string[] = [];
        const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
        let pMatch: RegExpExecArray | null;
        while ((pMatch = pRe.exec(cellMatch[1])) !== null) {
          const line = textifyInline(pMatch[1]);
          if (line) pLines.push(line);
        }
        cells.push(pLines.join(' '));
      }
      const rowText = cells.filter(Boolean).join(' | ').trim();
      if (rowText) rowLines.push(rowText);
    }
    const idx = tables.length;
    tables.push(rowLines.join('\n'));
    return `<w:p><w:r><w:t>${tableTokenPrefix}${idx}__</w:t></w:r></w:p>`;
  });

  const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = paraRe.exec(withoutTables)) !== null) {
    const line = textifyInline(pMatch[1]);
    if (!line) continue;
    const tblPlaceholder = /^__MIYAR_DOCX_TBL_(\d+)__$/.exec(line);
    if (tblPlaceholder) {
      const tblText = tables[Number(tblPlaceholder[1])];
      if (tblText) blocks.push(tblText);
    } else {
      blocks.push(line);
    }
  }

  return normalizeExtractedText(blocks.join('\n\n'));
}

interface ZipCentralEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/**
 * Lightweight, CommonJS-safe ZIP reader using Node built-in `zlib`.
 * Parses the End-of-Central-Directory record and Central Directory safely with zip-bomb caps.
 */
function readZipXmlEntries(buffer: Buffer, targetFilter: (name: string) => boolean): Map<string, string> {
  const result = new Map<string, string>();
  const minEocdSize = 22;
  const maxCommentSize = 65535;
  const searchStart = Math.max(0, buffer.length - minEocdSize - maxCommentSize);

  let eocdOffset = -1;
  for (let i = buffer.length - minEocdSize; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'ملف Word (.docx) تالف أو غير مكتمل.',
      detail: 'ZIP End-of-Central-Directory signature not found.',
    });
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_TOO_LARGE',
      status: 413,
      message: 'ملف Word (.docx) يحتوي على عدد غير آمن من العناصر الداخلية.',
      detail: `ZIP entry count ${totalEntries} exceeds safety cap ${MAX_ZIP_ENTRIES}.`,
    });
  }

  const entries: ZipCentralEntry[] = [];
  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_INVALID',
        status: 400,
        message: 'بنية ملف Word (.docx) الداخلية غير صالحة.',
        detail: `Invalid ZIP central directory header at offset ${cursor}.`,
      });
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + fileNameLen;
    if (nameEnd > buffer.length) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_INVALID',
        status: 400,
        message: 'بنية ملف Word (.docx) الداخلية غير مكتملة.',
        detail: 'Truncated ZIP entry filename.',
      });
    }
    const name = buffer.subarray(cursor + 46, nameEnd).toString('utf8');
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = nameEnd + extraLen + commentLen;
  }

  let totalUnzipped = 0;
  for (const entry of entries) {
    if (!targetFilter(entry.name)) continue;
    if (entry.uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_TOO_LARGE',
        status: 413,
        message: 'محتوى مستند Word (.docx) يتجاوز الحد الأقصى الآمن للاستخراج.',
        detail: `Entry ${entry.name} uncompressed size ${entry.uncompressedSize} exceeds ${MAX_ZIP_ENTRY_BYTES}.`,
      });
    }
    const lh = entry.localHeaderOffset;
    if (lh + 30 > buffer.length || buffer.readUInt32LE(lh) !== 0x04034b50) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_INVALID',
        status: 400,
        message: 'تعذر قراءة قسم داخلي في ملف Word (.docx).',
        detail: `Invalid local file header for ${entry.name}.`,
      });
    }
    const localNameLen = buffer.readUInt16LE(lh + 26);
    const localExtraLen = buffer.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buffer.length) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_INVALID',
        status: 400,
        message: 'بيانات ملف Word (.docx) مبتورة أو تالفة.',
        detail: `Truncated compressed payload for ${entry.name}.`,
      });
    }
    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let unzipped: Buffer;
    if (entry.compressionMethod === 0) {
      unzipped = compressedSlice;
    } else if (entry.compressionMethod === 8) {
      try {
        unzipped = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_ZIP_ENTRY_BYTES,
        });
      } catch (err: any) {
        const isRange = err?.code === 'ERR_BUFFER_TOO_LARGE';
        throw new DocumentExtractionError({
          code: isRange ? 'AI_DOCUMENT_TOO_LARGE' : 'AI_DOCUMENT_INVALID',
          status: isRange ? 413 : 400,
          message: isRange
            ? 'حجم محتوى Word (.docx) بعد فك الضغط يتجاوز الحد الآمن.'
            : 'تعذر فك ضغط مستند Word (.docx).',
          detail: `inflateRawSync failed for ${entry.name}: ${String(err?.message || err)}`,
        });
      }
    } else {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_INVALID',
        status: 400,
        message: 'طريقة ضغط غير مدعومة داخل ملف Word (.docx).',
        detail: `Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.name}.`,
      });
    }

    totalUnzipped += unzipped.byteLength;
    if (totalUnzipped > MAX_TOTAL_UNZIPPED_XML_BYTES) {
      throw new DocumentExtractionError({
        code: 'AI_DOCUMENT_TOO_LARGE',
        status: 413,
        message: 'إجمالي حجم نصوص ملف Word (.docx) يتجاوز الحد الأقصى الآمن.',
        detail: `Total extracted XML size exceeds ${MAX_TOTAL_UNZIPPED_XML_BYTES} bytes.`,
      });
    }

    result.set(entry.name, unzipped.toString('utf8'));
  }

  return result;
}

export async function extractPdfTextFromBuffer(
  buffer: Buffer,
  options?: { maxPages?: number; maxChars?: number; sampleLarge?: boolean }
): Promise<DocumentExtractionResult> {
  if (!hasPdfHeader(buffer)) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'الملف المرفوع ليس ملف PDF صالحاً (ترويسة الملف غير مطابقة).',
      detail: 'Missing %PDF header signature.',
    });
  }

  const maxPages = options?.maxPages ?? 40;
  const maxChars = options?.maxChars ?? DEFAULT_MAX_EXTRACTED_TEXT_CHARS;

  let doc: any = null;
  let loadingTask: any = null;
  try {
    const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
    });
    doc = await loadingTask.promise;

    const actualPages = Number(doc.numPages || 0);
    if (actualPages <= 0) {
      return {
        format: 'pdf',
        text: '',
        pageCount: 0,
        pages: [],
        isEmptyText: true,
      };
    }

    const pageIndices: number[] = [];
    if (options?.sampleLarge && actualPages > maxPages) {
      const frontCount = Math.min(actualPages, 15);
      for (let i = 1; i <= frontCount; i++) pageIndices.push(i);
      const remainingSlots = Math.max(1, maxPages - frontCount);
      const step = Math.max(1, Math.floor((actualPages - frontCount) / remainingSlots));
      for (let p = frontCount + 1; p <= actualPages && pageIndices.length < maxPages; p += step) {
        pageIndices.push(p);
      }
    } else {
      const limit = Math.min(actualPages, maxPages);
      for (let p = 1; p <= limit; p++) pageIndices.push(p);
    }

    const pages: ExtractedDocumentPage[] = [];
    const formattedParts: string[] = [];

    for (const pageNum of pageIndices) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = (textContent?.items || [])
        .map((item: any) => {
          const str = typeof item?.str === 'string' ? item.str : '';
          return item?.hasEOL ? `${str}\n` : `${str} `;
        })
        .join('');
      const cleanPage = normalizeExtractedText(pageText, options?.sampleLarge ? 2000 : 12_000);
      if (cleanPage) {
        pages.push({ pageNumber: pageNum, text: cleanPage });
        formattedParts.push(`[صفحة ${pageNum}]: ${cleanPage}`);
      }
    }

    const combinedText = normalizeExtractedText(formattedParts.join('\n\n'), maxChars);
    return {
      format: 'pdf',
      text: combinedText,
      pageCount: actualPages,
      pages,
      isEmptyText: !isMeaningfulText(pages.map((p) => p.text).join(' ')),
    };
  } catch (err: any) {
    if (err instanceof DocumentExtractionError) throw err;
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'تعذر قراءة ملف PDF. تأكد من أن الملف سليم وغير محمي بكلمة مرور.',
      detail: `pdfjs extraction failed: ${String(err?.message || err).slice(0, 240)}`,
    });
  } finally {
    if (doc) await doc.cleanup().catch(() => {});
    if (loadingTask) await loadingTask.destroy().catch(() => {});
  }
}

export function extractDocxTextFromBuffer(
  buffer: Buffer,
  options?: { maxChars?: number }
): DocumentExtractionResult {
  if (!hasZipHeader(buffer)) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'الملف المرفوع ليس مستند Word (.docx) صالحاً.',
      detail: 'Missing ZIP (PK) magic signature for OOXML .docx container.',
    });
  }

  const xmlEntries = readZipXmlEntries(
    buffer,
    (name) =>
      name === 'word/document.xml' ||
      name === 'word/footnotes.xml' ||
      /^word\/header\d*\.xml$/i.test(name) ||
      /^word\/footer\d*\.xml$/i.test(name)
  );

  const mainXml = xmlEntries.get('word/document.xml');
  if (!mainXml) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'الملف المرفوع لا يحتوي على بنية مستند Word (.docx) صالحة (word/document.xml مفقود).',
      detail: 'ZIP archive does not contain word/document.xml.',
    });
  }

  const segments: string[] = [];
  const mainText = extractTextFromWordXml(mainXml);
  if (mainText) segments.push(mainText);

  const footnotesXml = xmlEntries.get('word/footnotes.xml');
  if (footnotesXml) {
    const fnText = extractTextFromWordXml(footnotesXml);
    if (fnText) segments.push(fnText);
  }

  if (segments.length === 0) {
    for (const [name, xml] of xmlEntries.entries()) {
      if (name === 'word/document.xml' || name === 'word/footnotes.xml') continue;
      const t = extractTextFromWordXml(xml);
      if (t) segments.push(t);
    }
  }

  const combinedText = normalizeExtractedText(
    segments.join('\n\n'),
    options?.maxChars ?? DEFAULT_MAX_EXTRACTED_TEXT_CHARS
  );
  const empty = !isMeaningfulText(combinedText);

  return {
    format: 'docx',
    text: combinedText,
    pageCount: 1,
    pages: combinedText ? [{ pageNumber: 1, text: combinedText }] : [],
    isEmptyText: empty,
  };
}

/**
 * Unified text-first document extractor (Single Source of Truth) for `.pdf` and `.docx`.
 * Rejects legacy binary `.doc` with 422 `AI_DOC_LEGACY_UNSUPPORTED` and invalid/oversized payloads cleanly.
 */
export async function extractDocumentText(params: {
  buffer: Buffer;
  mimeType?: string;
  filename?: string;
  maxBytes?: number;
  maxPages?: number;
  maxChars?: number;
  sampleLarge?: boolean;
}): Promise<DocumentExtractionResult> {
  const { buffer, mimeType, filename } = params;
  const maxBytes = params.maxBytes ?? DEFAULT_MAX_DOCUMENT_BYTES;

  if (!buffer || buffer.byteLength === 0) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_INVALID',
      status: 400,
      message: 'الملف المرفوع فارغ أو تعذرت قراءته.',
      detail: 'Document buffer is empty.',
    });
  }
  if (buffer.byteLength > maxBytes) {
    throw new DocumentExtractionError({
      code: 'AI_DOCUMENT_TOO_LARGE',
      status: 413,
      message: `حجم الملف المرفق يتجاوز الحد الأقصى المسموح (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      detail: `Document size ${buffer.byteLength} bytes exceeds limit ${maxBytes} bytes.`,
    });
  }

  // Always reject legacy binary `.doc` cleanly before attempting ZIP/PDF parsing
  if (isLegacyDocMimeOrName(mimeType, filename) || hasOle2Header(buffer)) {
    throw createLegacyDocError();
  }

  if (isPdfMimeOrName(mimeType, filename) || hasPdfHeader(buffer)) {
    return extractPdfTextFromBuffer(buffer, {
      maxPages: params.maxPages,
      maxChars: params.maxChars,
      sampleLarge: params.sampleLarge,
    });
  }

  if (isDocxMimeOrName(mimeType, filename) || hasZipHeader(buffer)) {
    return extractDocxTextFromBuffer(buffer, {
      maxChars: params.maxChars,
    });
  }

  throw new DocumentExtractionError({
    code: 'AI_DOCUMENT_UNSUPPORTED_FORMAT',
    status: 400,
    message: 'صيغة الملف غير مدعومة. الصيغ المدعومة هي PDF (.pdf) و Word (.docx) فقط.',
    detail: `Unsupported document mimeType="${mimeType || ''}", filename="${filename || ''}".`,
  });
}
