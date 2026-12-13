import type { PDFPageProxy } from 'pdfjs-dist';

export interface RenderedPdfPageImage {
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png';
}

/**
 * Renders a PDF.js page into a size-bounded, OCR-optimized JPEG image
 * (with solid white paper background) to avoid multi-megabyte PNG payloads
 * that cause upload/inference timeouts.
 */
export async function renderPdfPageToOptimizedImage(
  page: PDFPageProxy,
  options: {
    targetScale?: number;
    maxDimensionPx?: number;
    jpegQuality?: number;
  } = {}
): Promise<RenderedPdfPageImage> {
  const targetScale = options.targetScale ?? 1.4;
  const maxDimensionPx = options.maxDimensionPx ?? 1500;
  const jpegQuality = options.jpegQuality ?? 0.85;

  const baseViewport = page.getViewport({ scale: 1 });
  const maxBaseDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const clampedScale = Math.min(targetScale, maxDimensionPx / maxBaseDim);
  const effectiveScale = Math.max(0.75, clampedScale);
  const viewport = page.getViewport({ scale: effectiveScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('تعذر تهيئة لوحة الرسم لاستخراج الصفحة المصورة.');
  }

  try {
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;

    // Composite white paper background behind transparent PDF canvas pixels
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
    if (jpegDataUrl.startsWith('data:image/jpeg')) {
      return { dataUrl: jpegDataUrl, mimeType: 'image/jpeg' };
    }

    return {
      dataUrl: canvas.toDataURL('image/png'),
      mimeType: 'image/png',
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
