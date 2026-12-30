import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      outDir: 'dist',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/react-router/') ||
              id.includes('/node_modules/react-router-dom/') ||
              id.includes('/node_modules/scheduler/') ||
              id.includes('/node_modules/zustand/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/firebase/') || id.includes('/node_modules/@firebase/')) {
              return 'vendor-firebase';
            }
            if (id.includes('/node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
            if (
              id.includes('/node_modules/katex/') ||
              id.includes('/node_modules/rehype-katex/') ||
              id.includes('/node_modules/remark-math/') ||
              id.includes('/node_modules/remark-gfm/') ||
              id.includes('/node_modules/react-markdown/') ||
              id.includes('/node_modules/micromark') ||
              id.includes('/node_modules/mdast-') ||
              id.includes('/node_modules/hast-') ||
              id.includes('/node_modules/unist-') ||
              id.includes('/node_modules/unified/') ||
              id.includes('/node_modules/vfile') ||
              id.includes('/node_modules/parse5/') ||
              id.includes('/node_modules/property-information/') ||
              id.includes('/node_modules/zwitch/') ||
              id.includes('/node_modules/trough/') ||
              id.includes('/node_modules/bail/')
            ) {
              return 'vendor-katex';
            }
            if (
              id.includes('/node_modules/recharts/') ||
              id.includes('/node_modules/d3-') ||
              id.includes('/node_modules/d3/') ||
              id.includes('/node_modules/internmap/') ||
              id.includes('/node_modules/victory-vendor/') ||
              id.includes('/node_modules/decimal.js-light/') ||
              id.includes('/node_modules/eventemitter3/') ||
              id.includes('/node_modules/reselect/')
            ) {
              return 'vendor-charts';
            }
            if (id.includes('/node_modules/pdfjs-dist/')) {
              return 'vendor-pdf';
            }
            if (id.includes('/node_modules/xlsx/')) {
              return 'vendor-xlsx';
            }
            if (
              id.includes('/node_modules/motion/') ||
              id.includes('/node_modules/framer-motion/') ||
              id.includes('/node_modules/motion-dom/') ||
              id.includes('/node_modules/motion-utils/')
            ) {
              return 'vendor-motion';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
