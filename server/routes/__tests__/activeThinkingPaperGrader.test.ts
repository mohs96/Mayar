import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../../app';
import {
  estimateBase64Bytes,
  normalizePaperRubricBreakdown,
  validatePaperImageInput,
} from '../activeThinking';

test('validatePaperImageInput rejects unsupported MIME types with 400 INVALID_IMAGE_MIME', () => {
  for (const mimeType of ['image/gif', 'application/pdf', 'text/plain', '']) {
    const res = validatePaperImageInput({ mimeType, imageBase64: 'AAAA' });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 400);
      assert.equal(res.code, 'INVALID_IMAGE_MIME');
    }
  }
});

test('validatePaperImageInput rejects missing image with 400 MISSING_IMAGE', () => {
  const res = validatePaperImageInput({ mimeType: 'image/jpeg', imageBase64: '   ' });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 400);
    assert.equal(res.code, 'MISSING_IMAGE');
  }
});

test('validatePaperImageInput rejects base64 payloads larger than 2.6 MB with 413 IMAGE_TOO_LARGE', () => {
  // ~2.72 MiB decoded = 3.8M base64 chars (cap is 2.6 * 1024 * 1024 = 2,726,297 bytes)
  const oversizedBase64 = 'A'.repeat(3_800_000);
  assert.ok(estimateBase64Bytes(oversizedBase64) > 2.6 * 1024 * 1024);

  const res = validatePaperImageInput({
    mimeType: 'image/jpeg',
    imageBase64: oversizedBase64,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 413);
    assert.equal(res.code, 'IMAGE_TOO_LARGE');
  }
});

test('validatePaperImageInput accepts valid JPEG, PNG, and WEBP data URLs within size cap', () => {
  const smallPayload = Buffer.from('miyar-notebook-photo').toString('base64');
  for (const mimeType of ['image/jpeg', 'image/png', 'image/webp'] as const) {
    const res = validatePaperImageInput({
      mimeType,
      imageBase64: `data:${mimeType};base64,${smallPayload}`,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.mimeType, mimeType);
      assert.equal(res.base64Clean, smallPayload);
      assert.equal(res.byteSize, Buffer.from('miyar-notebook-photo').byteLength);
    }
  }
});

test('normalizePaperRubricBreakdown rescales non-10 sums cleanly to 10 and preserves full marks on rounding drift', () => {
  const result = normalizePaperRubricBreakdown(
    [
      { criterionAr: 'القانون', awardedMarks: 4, maxMarks: 2, status: 'correct', noteAr: 'ممتاز' },
      { criterionAr: 'التعويض', awardedMarks: 1, maxMarks: 2, status: 'partial', noteAr: 'ناقص إشارة' },
      { criterionAr: 'الناتج', awardedMarks: 0, maxMarks: 2, status: 'wrong', noteAr: 'خطأ' },
    ],
    10,
    'clear'
  );

  const maxSum = Number(
    result.rubricBreakdown.reduce((sum, item) => sum + item.maxMarks, 0).toFixed(1)
  );
  const awardedSum = Number(
    result.rubricBreakdown.reduce((sum, item) => sum + item.awardedMarks, 0).toFixed(1)
  );

  assert.equal(maxSum, 10);
  assert.equal(result.totalScore, awardedSum);
  assert.equal(result.rubricBreakdown[0].awardedMarks, result.rubricBreakdown[0].maxMarks);
  assert.equal(result.percentage, 51);
  assert.equal(result.verdict, 'partial');
});

test('normalizePaperRubricBreakdown zeroes score and skips rubric when image is unreadable', () => {
  const result = normalizePaperRubricBreakdown(
    [{ criterionAr: 'خطوة', awardedMarks: 8, maxMarks: 10, status: 'correct', noteAr: '' }],
    10,
    'unreadable'
  );
  assert.deepEqual(result.rubricBreakdown, []);
  assert.equal(result.totalScore, 0);
  assert.equal(result.percentage, 0);
  assert.equal(result.verdict, 'needs_retry');
});

test('POST /api/student/active-thinking/grade-paper requires authentication and removed voice route returns 404', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid test server address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const gradeRes = await fetch(`${baseUrl}/api/student/active-thinking/grade-paper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'freeform', mimeType: 'image/jpeg', imageBase64: 'AAAA' }),
    });
    assert.equal(gradeRes.status, 401);

    const removedPath = ['/api', ['live', 'translate'].join('-'), 'options'].join('/');
    const legacyRes = await fetch(`${baseUrl}${removedPath}`);
    assert.equal(legacyRes.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
