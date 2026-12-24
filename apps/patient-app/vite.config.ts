import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        id: '/',
        name: '顺心健康 · 健康管家',
        short_name: '顺心健康',
        description: '顺心健康健康管家：记录血压血糖，查看趋势，获取安全反馈。',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f8fafc',
        theme_color: '#0f766e',
        categories: ['health', 'medical'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        // Never serve the app shell for API calls.
        navigateFallbackDenylist: [
          /^\/v1\//,
          /^\/api\//,
          // The static 12-episode handbook lives under /diabetes-science/ and
          // must not be replaced by the patient app shell.
          /^\/diabetes-science(\/|$)/,
          // The hypertension handbook uses the same static-app pattern.
          /^\/hypertension-science(\/|$)/,
        ],
        // from=app / uid=<patient> only pass UI context, not content. Ignoring
        // them lets the precached handbook still open when the phone is offline.
        ignoreURLParametersMatching: [/^from$/, /^uid$/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        // Intentionally no runtimeCaching: health API responses must not be
        // cached by the service worker (PHI and stale consent risk).
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    allowedHosts: ['.trycloudflare.com', '.jlin10254.ccwu.cc'],
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    allowedHosts: ['.trycloudflare.com', '.jlin10254.ccwu.cc'],
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
});
