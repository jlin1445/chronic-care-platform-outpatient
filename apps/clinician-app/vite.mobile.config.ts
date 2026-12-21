import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/m/',
  plugins: [react()],
  build: {
    outDir: 'dist-mobile',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: 'index.mobile.html',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5175,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4175,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
});