import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { afterEach, describe, it } from 'node:test';
import express from 'express';
import {
  base64ToDocumentBuffer,
  createLegacyDocError,
  createScannedPdfError,
  DOCX_MIME_TYPE,
  DocumentExtractionError,
  extractDocumentText,
  isDocxMimeOrName,
  isLegacyDocMimeOrName,
  isPdfMimeOrName,
  LEGACY_DOC_MIME_TYPE,
  PDF_MIME_TYPE,
} from '../../lib/documentTextExtractor';
import {
  AiClientError,
  callGroqChatCompletions,
  convertGeminiContentsToGroqMessages,
  hasConfiguredVisionSupport,
} from '../../services/aiClient';

const ORIGINAL_ENV = {
  AI_PROVIDER: process.env.AI_PROVIDER,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_MODEL: process.env.GROQ_MODEL,
  GROQ_FAST_MODEL: process.env.GROQ_FAST_MODEL,
  GROQ_VISION_MODEL: process.env.GROQ_VISION_MODEL,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
};
const ORIGINAL_FETCH = globalThis.fetch;

function restoreEnvAndFetch() {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  globalThis.fetch = ORIGINAL_FETCH;
}

function configureGroqTextOnly() {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_VISION_MODEL;
  process.env.AI_PROVIDER = 'groq';
  process.env.GROQ_API_KEY = 'mock-groq-test-key-123456';
  process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
  process.env.GROQ_FAST_MODEL = 'openai/gpt-oss-20b';
}

afterEach(() => {
  restoreEnvAndFetch();
});

/**
 * Minimal CRC-32 + DEFLATE ZIP builder for creating authentic in-memory .docx archives.
 */
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; content: string | Buffer; method?: 0 | 8 }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
    const method = entry.method ?? 8;
    const compBuf = method === 8 ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compBuf.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function buildMinimalPdf(textLines: string[]): Buffer {
  const escapedLines = textLines.map((line) =>
    line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );
  const streamBody =
    escapedLines.length > 0
      ? `BT /F1 14 Tf 50 720 Td 18 TL ${escapedLines.map((l) => `(${l}) Tj T*`).join(' ')} ET`
      : '';

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}

function buildSampleDocxBuffer(): Buffer {
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><w:r><w:t>الفصل الأول: الأعداد المركبة — الصف السادس العلمي</w:t></w:r></w:p>
    <w:p><w:r><w:t>تعريف العدد المركب:</w:t></w:r><w:r><w:t> </w:t></w:r><m:oMath><m:r><m:t>z = a + bi</m:t></m:r></m:oMath></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>الرمز</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>القيمة</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>i^2</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>-1</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

  return buildZip([
    { name: '[Content_Types].xml', content: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

describe('documentTextExtractor (PDF / DOCX / legacy DOC)', () => {
  it('extracts Arabic paragraphs, OOXML math, and tables from a DEFLATE-compressed .docx buffer', async () => {
    const docxBuf = buildSampleDocxBuffer();
    const result = await extractDocumentText({
      buffer: docxBuf,
      mimeType: DOCX_MIME_TYPE,
      filename: 'chapter1.docx',
    });

    assert.equal(result.format, 'docx');
    assert.equal(result.isEmptyText, false);
    assert.ok(result.pageCount >= 1);
    assert.ok(result.text.includes('الفصل الأول: الأعداد المركبة'));
    assert.ok(result.text.includes('z = a + bi'));
    assert.ok(result.text.includes('الرمز | القيمة'));
    assert.ok(result.text.includes('i^2 | -1'));
  });

  it('extracts text cleanly from a minimal text-based .pdf buffer', async () => {
    const pdfBuf = buildMinimalPdf([
      'Chapter 1 Complex Numbers Lesson',
      'Standard form z = a + bi where i^2 = -1',
    ]);
    const result = await extractDocumentText({
      buffer: pdfBuf,
      mimeType: PDF_MIME_TYPE,
      filename: 'lesson1.pdf',
    });

    assert.equal(result.format, 'pdf');
    assert.equal(result.pageCount, 1);
    assert.equal(result.isEmptyText, false);
    assert.ok(result.text.includes('Complex Numbers'));
    assert.ok(result.text.includes('z = a + bi'));
  });

  it('flags an empty/scanned .pdf buffer as isEmptyText: true without throwing', async () => {
    const scannedPdfBuf = buildMinimalPdf([]);
    const result = await extractDocumentText({
      buffer: scannedPdfBuf,
      mimeType: PDF_MIME_TYPE,
      filename: 'scan.pdf',
    });

    assert.equal(result.format, 'pdf');
    assert.equal(result.pageCount, 1);
    assert.equal(result.isEmptyText, true);
  });

  it('rejects legacy binary .doc OLE2 header and application/msword with 422 AI_DOC_LEGACY_UNSUPPORTED', async () => {
    const ole2Header = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    assert.equal(isLegacyDocMimeOrName(LEGACY_DOC_MIME_TYPE, 'old.doc'), true);
    assert.equal(isDocxMimeOrName(DOCX_MIME_TYPE, 'new.docx'), true);
    assert.equal(isPdfMimeOrName(PDF_MIME_TYPE, 'book.pdf'), true);

    await assert.rejects(
      () => extractDocumentText({ buffer: ole2Header, mimeType: LEGACY_DOC_MIME_TYPE, filename: 'old.doc' }),
      (err: any) =>
        err instanceof DocumentExtractionError &&
        err.code === 'AI_DOC_LEGACY_UNSUPPORTED' &&
        err.status === 422
    );

    await assert.rejects(
      () => extractDocumentText({ buffer: ole2Header, filename: 'legacy.doc' }),
      (err: any) =>
        err instanceof DocumentExtractionError &&
        err.code === 'AI_DOC_LEGACY_UNSUPPORTED' &&
        err.status === 422
    );
  });

  it('rejects corrupted PDF and zip missing word/document.xml with 400 AI_DOCUMENT_INVALID', async () => {
    const corruptPdf = Buffer.from('not a real pdf at all', 'utf8');
    await assert.rejects(
      () => extractDocumentText({ buffer: corruptPdf, mimeType: PDF_MIME_TYPE, filename: 'bad.pdf' }),
      (err: any) =>
        err instanceof DocumentExtractionError &&
        err.code === 'AI_DOCUMENT_INVALID' &&
        err.status === 400
    );

    const zipWithoutDocXml = buildZip([{ name: 'readme.txt', content: 'hello world' }]);
    await assert.rejects(
      () => extractDocumentText({ buffer: zipWithoutDocXml, mimeType: DOCX_MIME_TYPE, filename: 'fake.docx' }),
      (err: any) =>
        err instanceof DocumentExtractionError &&
        err.code === 'AI_DOCUMENT_INVALID' &&
        err.status === 400
    );
  });
});

describe('aiClient text-first PDF/DOCX routing to Groq', () => {
  it('converts .docx and text .pdf inlineData to pure text parts without image_url or AI_VISION_UNSUPPORTED', async () => {
    configureGroqTextOnly();
    assert.equal(hasConfiguredVisionSupport(), false);

    const docxBase64 = buildSampleDocxBuffer().toString('base64');
    const pdfBase64 = buildMinimalPdf([
      'Integration by Parts Example',
      'Compute integral of x e^x dx step by step',
    ]).toString('base64');

    const docxMessages = await convertGeminiContentsToGroqMessages([
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: DOCX_MIME_TYPE, data: docxBase64 } },
          { text: 'لخّص المحتوى التالي' },
        ],
      },
    ]);
    const docxPayload = JSON.stringify(docxMessages);
    assert.ok(!docxPayload.includes('image_url'));
    assert.ok(docxPayload.includes('الفصل الأول: الأعداد المركبة'));
    assert.ok(docxPayload.includes('i^2 | -1'));

    const pdfMessages = await convertGeminiContentsToGroqMessages([
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: PDF_MIME_TYPE, data: pdfBase64 } },
          { text: 'Extract lesson exercises' },
        ],
      },
    ]);
    const pdfPayload = JSON.stringify(pdfMessages);
    assert.ok(!pdfPayload.includes('image_url'));
    assert.ok(pdfPayload.includes('Integration by Parts'));
  });

  it('throws 422 AI_PDF_SCANNED_NO_TEXT (not AI_VISION_UNSUPPORTED) for scanned empty PDFs on Groq', async () => {
    configureGroqTextOnly();
    const emptyPdfBase64 = buildMinimalPdf([]).toString('base64');

    await assert.rejects(
      () =>
        convertGeminiContentsToGroqMessages([
          {
            role: 'user',
            parts: [{ inlineData: { mimeType: PDF_MIME_TYPE, data: emptyPdfBase64 } }],
          },
        ]),
      (err: any) =>
        err instanceof AiClientError &&
        err.code === 'AI_PDF_SCANNED_NO_TEXT' &&
        err.status === 422
    );
  });

  it('throws 422 AI_DOC_LEGACY_UNSUPPORTED for legacy .doc inlineData on Groq', async () => {
    configureGroqTextOnly();
    const ole2Base64 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).toString('base64');

    await assert.rejects(
      () =>
        convertGeminiContentsToGroqMessages([
          {
            role: 'user',
            parts: [{ inlineData: { mimeType: LEGACY_DOC_MIME_TYPE, data: ole2Base64 } }],
          },
        ]),
      (err: any) =>
        err instanceof AiClientError &&
        err.code === 'AI_DOC_LEGACY_UNSUPPORTED' &&
        err.status === 422
    );
  });

  it('routes extracted .docx text to Groq openai/gpt-oss-120b via mocked fetch and returns HTTP 200-equivalent result', async () => {
    configureGroqTextOnly();
    let capturedBody: any = null;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-test-docx',
          model: 'openai/gpt-oss-120b',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: '{"detectedFileType":"textbook","itemsCount":1}',
              },
              finish_reason: 'stop',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const app = express();
    app.use(express.json({ limit: '6mb' }));
    app.post('/test-extract', async (req, res) => {
      try {
        const { documentBase64, documentMimeType, textPages } = req.body || {};
        let extractedText = '';
        if (documentBase64) {
          const buf = base64ToDocumentBuffer(documentBase64);
          const result = await extractDocumentText({ buffer: buf, mimeType: documentMimeType });
          if (result.isEmptyText) {
            throw result.format === 'pdf' ? createScannedPdfError() : createLegacyDocError();
          }
          extractedText = result.text;
        } else if (Array.isArray(textPages)) {
          extractedText = textPages.map((p: any) => `[صفحة ${p.pageNumber}]\n${p.text}`).join('\n\n');
        }
        const { messages } = await convertGeminiContentsToGroqMessages([
          { role: 'user', parts: [{ text: extractedText }] },
        ]);
        const aiResp = await callGroqChatCompletions({
          messages,
          expectsJson: true,
        });
        return res.status(200).json({ ok: true, modelUsed: aiResp.modelUsed, data: JSON.parse(aiResp.text) });
      } catch (err: any) {
        if (err instanceof DocumentExtractionError || err instanceof AiClientError) {
          return res.status(err.status).json(err.toJSONPayload());
        }
        return res.status(500).json({ ok: false, error: String(err?.message || err) });
      }
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1) .docx upload -> HTTP 200 on openai/gpt-oss-120b with zero image_url
      const rDocx = await ORIGINAL_FETCH(`${baseUrl}/test-extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentBase64: buildSampleDocxBuffer().toString('base64'),
          documentMimeType: DOCX_MIME_TYPE,
        }),
      });
      assert.equal(rDocx.status, 200);
      const jDocx: any = await rDocx.json();
      assert.equal(jDocx.ok, true);
      assert.equal(jDocx.modelUsed, 'openai/gpt-oss-120b');
      assert.equal(capturedBody.model, 'openai/gpt-oss-120b');
      assert.ok(!JSON.stringify(capturedBody.messages).includes('image_url'));
      assert.ok(JSON.stringify(capturedBody.messages).includes('الأعداد المركبة'));

      // 2) PDF textPages -> HTTP 200 on openai/gpt-oss-120b
      const rText = await ORIGINAL_FETCH(`${baseUrl}/test-extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          textPages: [{ pageNumber: 3, text: 'موضوع النهايات والاشتقاق للصف السادس العلمي العراقي' }],
        }),
      });
      assert.equal(rText.status, 200);

      // 3) Empty scanned PDF -> HTTP 422 AI_PDF_SCANNED_NO_TEXT
      const rScan = await ORIGINAL_FETCH(`${baseUrl}/test-extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentBase64: buildMinimalPdf([]).toString('base64'),
          documentMimeType: PDF_MIME_TYPE,
        }),
      });
      assert.equal(rScan.status, 422);
      const jScan: any = await rScan.json();
      assert.equal(jScan.code, 'AI_PDF_SCANNED_NO_TEXT');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
