import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/pdfjs-dist/')) {
            return 'pdfjs';
          }
          if (id.includes('node_modules/pdf-lib/')) {
            return 'pdf-lib';
          }
          return undefined;
        },
      },
    },
  },
});
