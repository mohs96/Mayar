import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPageImagePayload } from '../../shared/smartCurriculumTypes';

/**
 * Zero-Storage Browser PDF Slicer powered by Vite-bundled pdfjs-dist.
 * - Never uploads raw PDF files to Supabase Storage, Cloudflare R2, or Vercel /tmp.
 * - Adaptive JPEG compression: scale=1.5, maxWidth=1400, quality=0.82 -> fallback 0.68 if > 1.3 MB.
 * - Renders a lightweight thumbnail (maxWidth=650, quality=0.65) for side-by-side Admin review.
 * - Immediately releases HTMLCanvasElement memory after each page (`width = 0; height = 0`).
 */

let workerInitialized = false;

function ensurePdfWorkerConfigured() {
  if (workerInitialized) return;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
  } catch {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';
  }
  workerInitialized = true;
}

export interface OpenedLocalPdf {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  destroy: () => Promise<void>;
}

export interface SlicedPdfPageResult {
  payload: PdfPageImagePayload;
  thumbnailDataUrl: string;
  estimatedBytes: number;
  width: number;
  height: number;
  usedQuality: number;
}

const MAX_SINGLE_PAGE_BYTES = Math.floor(1.3 * 1024 * 1024);

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function releaseCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  try {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // ignore cleanup failures
  }
}

export async function openLocalPdfForSlicing(file: File): Promise<OpenedLocalPdf> {
  ensurePdfWorkerConfigured();
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    pageCount: pdfDoc.numPages,
    pdfDoc,
    destroy: async () => {
      try {
        await loadingTask.destroy();
      } catch {
        // ignore
      }
    },
  };
}

/**
 * Extracts readable UTF-8 text directly from a local PDF page without canvas rendering.
 * Used for text-first Groq ingestion so text PDFs never trigger AI_VISION_UNSUPPORTED.
 */
export async function extractLocalPdfPageText(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const textContent = await page.getTextContent();
  const raw = (textContent?.items || [])
    .map((item: any) => {
      const str = typeof item?.str === 'string' ? item.str : '';
      return item?.hasEOL ? `${str}\n` : `${str} `;
    })
    .join('');
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function slicePdfPageToJpeg(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number
): Promise<SlicedPdfPageResult> {
  const page = await pdfDoc.getPage(pageNumber);
  let mainCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;

  try {
    const baseViewport = page.getViewport({ scale: 1 });
    const targetMaxWidth = 1400;
    const rawScale = 1.5;
    const scale =
      baseViewport.width * rawScale > targetMaxWidth
        ? targetMaxWidth / Math.max(1, baseViewport.width)
        : rawScale;

    const viewport = page.getViewport({ scale });
    mainCanvas = document.createElement('canvas');
    mainCanvas.width = Math.max(1, Math.floor(viewport.width));
    mainCanvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = mainCanvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('تعذر إنشاء مساحة الرسم لتحويل صفحة PDF.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, mainCanvas.width, mainCanvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
    } as any).promise;

    let usedQuality = 0.82;
    let base64Data = dataUrlToBase64(mainCanvas.toDataURL('image/jpeg', usedQuality));
    let estimatedBytes = estimateBase64Bytes(base64Data);

    if (estimatedBytes > MAX_SINGLE_PAGE_BYTES) {
      usedQuality = 0.68;
      base64Data = dataUrlToBase64(mainCanvas.toDataURL('image/jpeg', usedQuality));
      estimatedBytes = estimateBase64Bytes(base64Data);
    }

    // If still > 1.3 MB on extremely dense scans, downscale slightly to 1120px wide
    if (estimatedBytes > MAX_SINGLE_PAGE_BYTES && mainCanvas.width > 1120) {
      const scaledCanvas = document.createElement('canvas');
      const ratio = 1120 / mainCanvas.width;
      scaledCanvas.width = 1120;
      scaledCanvas.height = Math.max(1, Math.floor(mainCanvas.height * ratio));
      const sCtx = scaledCanvas.getContext('2d', { alpha: false });
      if (sCtx) {
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, scaledCanvas.width, scaledCanvas.height);
        sCtx.drawImage(mainCanvas, 0, 0, scaledCanvas.width, scaledCanvas.height);
        usedQuality = 0.66;
        base64Data = dataUrlToBase64(scaledCanvas.toDataURL('image/jpeg', usedQuality));
        estimatedBytes = estimateBase64Bytes(base64Data);
      }
      releaseCanvas(scaledCanvas);
    }

    // Side-by-side preview thumbnail (maxWidth 650, quality 0.65)
    const thumbMaxWidth = 650;
    const thumbRatio =
      mainCanvas.width > thumbMaxWidth ? thumbMaxWidth / mainCanvas.width : 1;
    thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.max(1, Math.floor(mainCanvas.width * thumbRatio));
    thumbCanvas.height = Math.max(1, Math.floor(mainCanvas.height * thumbRatio));
    const tCtx = thumbCanvas.getContext('2d', { alpha: false });
    let thumbnailDataUrl = '';
    if (tCtx) {
      tCtx.fillStyle = '#ffffff';
      tCtx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
      tCtx.drawImage(mainCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
      thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);
    }

    return {
      payload: {
        pageNumber,
        mimeType: 'image/jpeg',
        base64Data,
      },
      thumbnailDataUrl,
      estimatedBytes,
      width: mainCanvas.width,
      height: mainCanvas.height,
      usedQuality,
    };
  } finally {
    releaseCanvas(thumbCanvas);
    releaseCanvas(mainCanvas);
    try {
      page.cleanup();
    } catch {
      // ignore
    }
  }
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
