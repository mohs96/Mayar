export interface CompressedNotebookImage {
  imageBase64: string;
  mimeType: 'image/jpeg';
  previewDataUrl: string;
  width: number;
  height: number;
  approxBytes: number;
}

const MAX_DIMENSION = 1400;
const FIRST_PASS_QUALITY = 0.82;
const SECOND_PASS_QUALITY = 0.68;
const SECOND_PASS_THRESHOLD_BYTES = 1.8 * 1024 * 1024;
const HARD_MAX_BYTES = 2.5 * 1024 * 1024;

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Light contrast enhancement on grayscale-preserving channels so faint pencil/pen
 * handwriting reads more reliably without distorting symbols or strokes.
 */
function applyLightContrast(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const factor = 1.12;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.max(0, Math.min(255, (d[i] - 128) * factor + 128));
      d[i + 1] = Math.max(0, Math.min(255, (d[i + 1] - 128) * factor + 128));
      d[i + 2] = Math.max(0, Math.min(255, (d[i + 2] - 128) * factor + 128));
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Non-fatal; proceed without contrast adjustment
  }
}

async function decodeImageSource(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            'تعذر قراءة صيغة الصورة في هذا المتصفح (إذا كانت HEIC من الآيفون يرجى التقاط صورة JPEG/PNG أو اختيار لقطة شاشة واضحة).'
          )
        );
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Client-side zero-storage notebook photo compressor.
 * Compresses purely in browser memory and NEVER uploads to Supabase Storage or R2.
 */
export async function compressNotebookImage(file: File): Promise<CompressedNotebookImage> {
  if (!file) {
    throw new Error('لم يتم اختيار أي صورة.');
  }

  const mime = (file.type || '').toLowerCase();
  const allowed =
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === '';
  if (!allowed) {
    throw new Error('يرجى اختيار صورة بصيغة JPEG أو PNG أو WEBP فقط.');
  }

  const source = await decodeImageSource(file);
  const canvas = document.createElement('canvas');

  try {
    if (!source.width || !source.height) {
      throw new Error('أبعاد الصورة غير صالحة. يرجى إعادة التصوير.');
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(source.width, source.height));
    const targetW = Math.max(1, Math.round(source.width * scale));
    const targetH = Math.max(1, Math.round(source.height * scale));

    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('تعذر تهيئة معالج الصورة في المتصفح.');
    }

    // White background so transparent PNGs stay legible
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    source.draw(ctx, targetW, targetH);
    applyLightContrast(ctx, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/jpeg', FIRST_PASS_QUALITY);
    let base64 = dataUrlToBase64(dataUrl);
    let approxBytes = estimateBase64Bytes(base64);

    if (approxBytes > SECOND_PASS_THRESHOLD_BYTES) {
      dataUrl = canvas.toDataURL('image/jpeg', SECOND_PASS_QUALITY);
      base64 = dataUrlToBase64(dataUrl);
      approxBytes = estimateBase64Bytes(base64);
    }

    if (approxBytes > HARD_MAX_BYTES) {
      throw new Error(
        `حجم الصورة بعد الضغط (${(approxBytes / (1024 * 1024)).toFixed(2)} MB) يتجاوز الحد المسموح (2.5 MB). يرجى قص الحواف أو التصوير من مسافة أوضح.`
      );
    }

    return {
      imageBase64: base64,
      mimeType: 'image/jpeg',
      previewDataUrl: dataUrl,
      width: targetW,
      height: targetH,
      approxBytes,
    };
  } finally {
    source.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}
