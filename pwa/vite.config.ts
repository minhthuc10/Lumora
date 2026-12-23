import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.GITHUB_PAGES_BASE || '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/icon-192.svg', 'icons/icon-512.svg', 'icons/icon-maskable.svg'],
      manifest: {
        name: 'Lumora',
        short_name: 'Lumora',
        description: 'IPTV and Stremio media player with Material 3 Expressive living-art theming. Bring your own playlists and addons.',
        theme_color: '#0e0e11',
        background_color: '#0e0e11',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        categories: ['entertainment', 'multimedia', 'video'],
        icons: [
          {
            src: 'icons/icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: 'icons/icon-maskable.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          { name: 'Live TV', short_name: 'Live TV', url: `${base}?tab=live` },
          { name: 'Movies', short_name: 'Movies', url: `${base}?tab=movies` },
          { name: 'Series', short_name: 'Series', url: `${base}?tab=series` },
          { name: 'TV Guide', short_name: 'Guide', url: `${base}?tab=guide` },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/v3-cinemeta\.strem\.io\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'cinemeta-cache',
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 12 },
            },
          },
          {
            urlPattern: /^https:\/\/images\.metahub\.space\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'poster-art-cache',
              expiration: { maxEntries: 250, maxAgeSeconds: 60 * 60 * 24 * 7 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
  },
});
