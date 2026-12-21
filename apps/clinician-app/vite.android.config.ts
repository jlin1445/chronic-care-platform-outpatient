import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Capacitor build: the same mobile clinician UI, but mounted at the WebView
// origin root instead of the web /m/ sub-path.
export default defineConfig({
  base: '/',
  plugins: [react()],
  build: {
    outDir: 'dist-android',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: 'index.android.html',
      },
    },
  },
});
