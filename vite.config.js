import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const PRODUCTION_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "child-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "media-src 'none'"
].join('; ') + ';';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
};

function injectProductionCsp() {
  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: PRODUCTION_CSP
          },
          injectTo: 'head-prepend'
        }
      ];
    }
  };
}

export default defineConfig({
  base: '/DBF_Editor_Web/',
  plugins: [
    tailwindcss(),
    injectProductionCsp(),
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
    open: true,
    headers: SECURITY_HEADERS
  },
  preview: {
    headers: {
      ...SECURITY_HEADERS,
      'Content-Security-Policy': `${PRODUCTION_CSP} frame-ancestors 'none';`
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
});
