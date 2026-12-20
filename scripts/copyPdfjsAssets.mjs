import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const workerSrc = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
const workerDestDir = path.join(rootDir, 'public', 'pdfjs', 'build');
const workerDest = path.join(workerDestDir, 'pdf.worker.min.mjs');

const cmapsSrcDir = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'cmaps');
const cmapsDestDir = path.join(rootDir, 'public', 'pdfjs', 'cmaps');

if (!fs.existsSync(workerSrc)) {
  console.warn('[copyPdfjsAssets] pdf.worker.min.mjs not found at:', workerSrc);
} else {
  fs.mkdirSync(workerDestDir, { recursive: true });
  fs.copyFileSync(workerSrc, workerDest);
  console.log('[copyPdfjsAssets] Copied pdf.worker.min.mjs -> public/pdfjs/build/');
}

if (!fs.existsSync(cmapsSrcDir)) {
  console.warn('[copyPdfjsAssets] cmaps directory not found at:', cmapsSrcDir);
} else {
  fs.rmSync(cmapsDestDir, { recursive: true, force: true });
  fs.mkdirSync(cmapsDestDir, { recursive: true });
  fs.cpSync(cmapsSrcDir, cmapsDestDir, { recursive: true });
  console.log('[copyPdfjsAssets] Copied cmaps -> public/pdfjs/cmaps/');
}
