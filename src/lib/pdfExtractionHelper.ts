import { pdfjsLib, PDFJS_CMAP_URL } from './pdfjsSetup';
import { renderPdfPageToOptimizedImage } from './pdfPageRenderer';

export interface PreparedMultimodalPdfPayload {
  fileName: string;
  totalPages: number;
  pdfBase64?: string;
  pagesSample: Array<{
    pageNumber: number;
    text: string;
    imageBase64?: string;
    mimeType?: string;
  }>;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

/**
 * Prepares a PDF File (local or fetched from Google Drive) for Gemini AI math analysis:
 * - Extracts embedded text per page in the requested range.
 * - Renders page JPEGs when pages are scanned/image-only, math-dense, oversized (>8MB), or sub-ranged.
 * - Attaches raw pdfBase64 directly when the entire PDF is compact (<= 8MB and <= 15 pages).
 */
export async function preparePdfForAiExtraction(
  file: File,
  options: {
    startPage?: number;
    endPage?: number;
    maxPages?: number;
    maxRenderedImages?: number;
    alwaysRenderMathImages?: boolean;
  } = {}
): Promise<PreparedMultimodalPdfPayload> {
  const objectUrl = URL.createObjectURL(file);
  const loadingTask = pdfjsLib.getDocument({
    url: objectUrl,
    disableAutoFetch: true,
    cMapUrl: PDFJS_CMAP_URL,
    cMapPacked: true,
    enableXfa: true,
  });

  const doc = await loadingTask.promise;
  try {
    const totalPages = doc.numPages;
    const rawStart = Math.max(1, Math.min(totalPages, Number(options.startPage) || 1));
    const maxPagesCap = Math.max(1, Number(options.maxPages) || 12);
    const requestedEnd =
      options.endPage && Number(options.endPage) >= rawStart
        ? Math.min(totalPages, Number(options.endPage))
        : Math.min(totalPages, rawStart + maxPagesCap - 1);
    const finalEnd = Math.min(requestedEnd, rawStart + maxPagesCap - 1);

    const isSubRange = rawStart > 1 || finalEnd < totalPages;
    const isCompactWholePdf = !isSubRange && file.size <= 8 * 1024 * 1024 && totalPages <= 14;

    const maxImages = Math.max(0, options.maxRenderedImages ?? 8);
    let renderedCount = 0;

    const pagesSample: PreparedMultimodalPdfPayload['pagesSample'] = [];

    for (let pageNum = rawStart; pageNum <= finalEnd; pageNum++) {
      const page = await doc.getPage(pageNum);
      const tc = await page.getTextContent();
      const pageText = tc.items
        .map((it: any) => it.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      const isScannedOrSparse = pageText.replace(/\s+/g, '').length < 45;
      const shouldRenderImage =
        renderedCount < maxImages &&
        (isScannedOrSparse || !isCompactWholePdf || Boolean(options.alwaysRenderMathImages));

      let imageBase64: string | undefined;
      let mimeType: string | undefined;

      if (shouldRenderImage) {
        try {
          const rendered = await renderPdfPageToOptimizedImage(page, {
            targetScale: 1.25,
            maxDimensionPx: 1350,
            jpegQuality: 0.8,
          });
          imageBase64 = rendered.dataUrl;
          mimeType = rendered.mimeType;
          renderedCount++;
        } catch (renderErr) {
          console.warn(`PDF page ${pageNum} render skipped:`, renderErr);
        }
      }

      pagesSample.push({
        pageNumber: pageNum,
        text: pageText.slice(0, 1600),
        imageBase64,
        mimeType,
      });
    }

    const compactBase64 = isCompactWholePdf
      ? arrayBufferToBase64(await file.arrayBuffer())
      : undefined;

    return {
      fileName: file.name,
      totalPages,
      pdfBase64: compactBase64,
      pagesSample,
    };
  } finally {
    await doc.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    URL.revokeObjectURL(objectUrl);
  }
}
