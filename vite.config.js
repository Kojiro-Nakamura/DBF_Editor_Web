import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/DBF_Editor_Web/',
  plugins: [
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        id: '/DBF_Editor_Web/',
        name: 'DBF Editor Web',
        short_name: 'DBF Editor',
        description: 'DBFファイルをブラウザ上で直接編集・保存できるオフライン対応のWebエディタ',
        lang: 'ja',
        start_url: '/DBF_Editor_Web/',
        scope: '/DBF_Editor_Web/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#ffffff',
        background_color: '#f8fafc',
        categories: ['productivity', 'utilities'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-maskable-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        file_handlers: [
          {
            action: '/DBF_Editor_Web/',
            accept: {
              'application/vnd.dbf': ['.dbf']
            }
          }
        ],
        launch_handler: {
          client_mode: ['focus-existing', 'auto']
        }
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,woff,woff2,ttf}'],
        cleanupOutdatedCaches: true
      }
    })
  ],
  server: {
    port: 3000,
    open: true
  },
  build: {
    outDir: 'dist'
  }
});
