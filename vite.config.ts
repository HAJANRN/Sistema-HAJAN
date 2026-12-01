import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.png', 'icon-192.png', 'icon-512.png', 'images/hajan-mark.png', 'images/hajan-logo.png'],
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/api\//,
            handler: 'NetworkOnly',
          },
          {
            // fontes (Inter, JetBrains Mono): baixadas uma vez e guardadas para uso offline
            urlPattern: /\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'fontes', expiration: { maxEntries: 24 } },
          },
        ],
      },
      manifest: {
        name: 'Sistemas HAJAN · Friboi',
        short_name: 'Sistemas HAJAN',
        description: 'Acompanhamento de entregas e emissão de pedidos HAJAN · Friboi',
        lang: 'pt-BR',
        theme_color: '#0b1a14',
        background_color: '#f4f5f2',
        display: 'standalone',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
});
