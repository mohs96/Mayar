import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type EducationalFileCategory = 'pdf' | 'docx' | 'image';

export interface AllowedFileRule {
  extension: string;
  category: EducationalFileCategory;
  canonicalMime: string;
  acceptedMimes: string[];
  maxBytes: number;
}

export const EDUCATIONAL_FILE_RULES: Record<string, AllowedFileRule> = {
  '.pdf': {
    extension: '.pdf',
    category: 'pdf',
    canonicalMime: 'application/pdf',
    acceptedMimes: ['application/pdf', 'application/x-pdf', 'application/octet-stream', ''],
    maxBytes: 1024 * 1024 * 1024, // 1 GB
  },
  '.docx': {
    extension: '.docx',
    category: 'docx',
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedMimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
      '',
    ],
    maxBytes: 100 * 1024 * 1024, // 100 MB
  },
  '.png': {
    extension: '.png',
    category: 'image',
    canonicalMime: 'image/png',
    acceptedMimes: ['image/png', 'application/octet-stream', ''],
    maxBytes: 25 * 1024 * 1024, // 25 MB
  },
  '.jpg': {
    extension: '.jpg',
    category: 'image',
    canonicalMime: 'image/jpeg',
    acceptedMimes: ['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream', ''],
    maxBytes: 25 * 1024 * 1024,
  },
  '.jpeg': {
    extension: '.jpeg',
    category: 'image',
    canonicalMime: 'image/jpeg',
    acceptedMimes: ['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream', ''],
    maxBytes: 25 * 1024 * 1024,
  },
  '.webp': {
    extension: '.webp',
    category: 'image',
    canonicalMime: 'image/webp',
    acceptedMimes: ['image/webp', 'application/octet-stream', ''],
    maxBytes: 25 * 1024 * 1024,
  },
  '.gif': {
    extension: '.gif',
    category: 'image',
    canonicalMime: 'image/gif',
    acceptedMimes: ['image/gif', 'application/octet-stream', ''],
    maxBytes: 25 * 1024 * 1024,
  },
};

export const ALLOWED_EXTENSIONS_LIST = Object.keys(EDUCATIONAL_FILE_RULES);

export const SAFE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const CANONICAL_MIME_ALLOWLIST: ReadonlySet<string> = new Set(
  Object.values(EDUCATIONAL_FILE_RULES).map((rule) => rule.canonicalMime)
);

export const CONTROL_CHARS_RE = /[\x00-\x1F\x7F-\x9F]+/g;

export const SAFE_R2_OBJECT_KEY_RE =
  /^educational-files\/(pdf|docx|image)\/[a-z0-9_-]{1,32}\/\d{4}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[a-zA-Z0-9._-]+\.(pdf|docx|png|jpg|jpeg|webp|gif)$/;

/**
 * Validates that an R2 object key strictly matches buildR2ObjectKey()'s format
 * and contains no path traversal or control characters.
 */
export function isValidR2ObjectKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  if (!key || key.includes('..') || key.includes('\\') || /[\x00-\x1F\x7F-\x9F]/.test(key)) {
    return false;
  }
  return SAFE_R2_OBJECT_KEY_RE.test(key);
}

/**
 * Validates that stored file_category, file_extension, and mime_type agree on a single
 * canonical allowed rule (blocks MIME spoofing such as text/html or image/svg+xml).
 */
export function isCanonicalMimeForRecord(params: {
  fileCategory: unknown;
  fileExtension: unknown;
  mimeType: unknown;
}): boolean {
  const category = String(params.fileCategory || '').trim().toLowerCase();
  const ext = String(params.fileExtension || '').trim().toLowerCase();
  const mime = String(params.mimeType || '').trim().toLowerCase();

  const rule = EDUCATIONAL_FILE_RULES[ext];
  if (!rule) return false;
  if (rule.category !== category) return false;
  if (rule.canonicalMime !== mime) return false;
  return CANONICAL_MIME_ALLOWLIST.has(mime);
}

/**
 * Validates filename extension, declared MIME type, and file size limit.
 */
export function validateDeclaredFile(params: {
  fileName: string;
  mimeType?: string;
  totalBytes: number;
}): {
  ok: true;
  rule: AllowedFileRule;
  originalFileName: string;
  sanitizedFileName: string;
} | {
  ok: false;
  status: number;
  error: string;
} {
  const baseName = path.basename(String(params.fileName || ''));
  const cleanOriginal = baseName
    .replace(/[\x00-\x1F\x7F-\x9F<>:"/\\|?*]+/g, '_')
    .trim()
    .slice(0, 180)
    .trim();
  if (!cleanOriginal) {
    return { ok: false, status: 400, error: 'اسم الملف غير صالح.' };
  }

  const ext = path.extname(cleanOriginal).toLowerCase();
  const rule = EDUCATIONAL_FILE_RULES[ext];
  if (!rule) {
    return {
      ok: false,
      status: 400,
      error: 'نوع الملف غير مدعوم. الأنواع المسموحة فقط: PDF و DOCX والصور (PNG, JPG, WEBP, GIF).',
    };
  }

  const normalizedMime = String(params.mimeType || '').trim().toLowerCase();
  if (normalizedMime && !rule.acceptedMimes.includes(normalizedMime)) {
    return {
      ok: false,
      status: 400,
      error: `نوع MIME المرسل (${normalizedMime}) لا يتطابق مع امتداد الملف (${ext}).`,
    };
  }

  if (!Number.isFinite(params.totalBytes) || params.totalBytes <= 0) {
    return { ok: false, status: 400, error: 'حجم الملف غير صالح أو فارغ (0 بايت).' };
  }

  if (params.totalBytes > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    return {
      ok: false,
      status: 413,
      error: `حجم الملف يتجاوز الحد الأقصى المسموح به لصيغة ${ext.toUpperCase()} (${maxMb >= 1024 ? '1 جيجابايت' : `${maxMb} ميجابايت`}).`,
    };
  }

  const stem = cleanOriginal.slice(0, cleanOriginal.length - ext.length) || 'file';
  const safeAsciiStem =
    stem
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/\.{2,}/g, '.')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 64)
      .replace(/^[._-]+|[._-]+$/g, '') || 'edu-file';

  return {
    ok: true,
    rule,
    originalFileName: cleanOriginal,
    sanitizedFileName: `${safeAsciiStem}${ext}`,
  };
}

/**
 * Verifies magic bytes at the beginning of a file buffer (chunk 0)
 * to block renamed executables, HTML, SVG, or spoofed payloads immediately.
 */
export function verifyMagicHeader(extension: string, buf: Buffer): boolean {
  if (!buf || buf.length < 4) return false;
  const ext = extension.toLowerCase();

  if (ext === '.pdf') {
    const limit = Math.min(buf.length - 5, 1024);
    for (let i = 0; i <= limit; i++) {
      if (
        buf[i] === 0x25 && // %
        buf[i + 1] === 0x50 && // P
        buf[i + 2] === 0x44 && // D
        buf[i + 3] === 0x46 && // F
        buf[i + 4] === 0x2d // -
      ) {
        return true;
      }
    }
    return false;
  }

  if (ext === '.docx') {
    // ZIP local file header PK\x03\x04
    return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  }

  if (ext === '.png') {
    if (buf.length < 8) return false;
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return pngSig.every((b, idx) => buf[idx] === b);
  }

  if (ext === '.jpg' || ext === '.jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }

  if (ext === '.webp') {
    if (buf.length < 12) return false;
    const riff = buf.subarray(0, 4).toString('ascii');
    const webp = buf.subarray(8, 12).toString('ascii');
    return riff === 'RIFF' && webp === 'WEBP';
  }

  if (ext === '.gif') {
    if (buf.length < 6) return false;
    const head = buf.subarray(0, 6).toString('ascii');
    return head === 'GIF87a' || head === 'GIF89a';
  }

  return false;
}

/**
 * Deep file integrity verification on the assembled file before uploading to R2:
 * - Re-checks magic bytes
 * - For DOCX: scans without unpacking to confirm `word/document.xml` or `[Content_Types].xml`
 *   exists inside the OOXML ZIP container (rejects generic .zip renamed to .docx)
 * - Computes streaming SHA-256 checksum
 */
export async function verifyCompletedFileIntegrity(
  filePath: string,
  extension: string
): Promise<{ valid: true; sha256: string } | { valid: false; reason: string }> {
  const ext = extension.toLowerCase();

  const headerBuf = Buffer.alloc(1024);
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const { bytesRead } = await fh.read(headerBuf, 0, headerBuf.length, 0);
    if (!verifyMagicHeader(ext, headerBuf.subarray(0, bytesRead))) {
      return {
        valid: false,
        reason: `ترويسة الملف الداخلية لا تطابق صيغة ${ext.toUpperCase()}.`,
      };
    }
  } finally {
    await fh.close();
  }

  let hasWordDocMarker = ext !== '.docx';
  let hasContentTypesMarker = ext !== '.docx';
  const targetA = Buffer.from('word/document.xml', 'utf8');
  const targetB = Buffer.from('[Content_Types].xml', 'utf8');
  let tailOverlap = Buffer.alloc(0);

  const sha256 = await new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });

    stream.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      hash.update(buf);

      if (ext === '.docx' && (!hasWordDocMarker || !hasContentTypesMarker)) {
        const searchBuf = tailOverlap.length > 0 ? Buffer.concat([tailOverlap, buf]) : buf;
        if (!hasWordDocMarker && searchBuf.includes(targetA)) {
          hasWordDocMarker = true;
        }
        if (!hasContentTypesMarker && searchBuf.includes(targetB)) {
          hasContentTypesMarker = true;
        }
        const keep = Math.min(searchBuf.length, 64);
        tailOverlap = Buffer.from(searchBuf.subarray(searchBuf.length - keep));
      }
    });

    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });

  if (ext === '.docx' && (!hasWordDocMarker || !hasContentTypesMarker)) {
    return {
      valid: false,
      reason: 'الملف المرفوع لا يحتوي على بنية مستند Word (.docx) صالحة.',
    };
  }

  return { valid: true, sha256 };
}

export function buildR2ObjectKey(params: {
  category: EducationalFileCategory;
  subjectName: string;
  sanitizedFileName: string;
}): string {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const slug =
    String(params.subjectName || 'general')
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 32) || 'math-g6';

  return `educational-files/${params.category}/${slug}/${ym}/${crypto.randomUUID()}-${params.sanitizedFileName}`;
}
