import './runtimePolyfills';
import * as pdfjsLib from 'pdfjs-dist';

export const PDFJS_WORKER_SRC = '/pdfjs/build/pdf.worker.min.mjs';
export const PDFJS_CMAP_URL = '/pdfjs/cmaps/';

if (typeof window !== 'undefined' && 'Worker' in window) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
}

export { pdfjsLib };
