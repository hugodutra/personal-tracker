import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { withPwa } from '@vite-pwa/sveltekit';

const kitConfig: Parameters<typeof sveltekit>[0] = {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
    runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
  },
  adapter: adapter()
};

// Configured against @vite-pwa/sveltekit v2 (`withPwa`, `strategies: 'generateSW'`, `generateSW`).
// Source: https://unplugin-pwa.netlify.app/frameworks/sveltekit
const pwaPlugins = () =>
  withPwa(kitConfig, {
    strategies: 'generateSW',
    registerType: 'autoUpdate',
    injectRegister: false,
    scope: '/',
    base: '/',
    manifest: {
      name: 'Six Months',
      short_name: 'Six Months',
      description: 'Personal training and body-metrics logbook',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#ECEAE4',
      background_color: '#ECEAE4',
      icons: [
        {
          src: '/icons/icon-192.png',
          sizes: '192x192',
          type: 'image/png'
        },
        {
          src: '/icons/icon-512.png',
          sizes: '512x512',
          type: 'image/png'
        },
        {
          src: '/icons/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ]
    },
    generateSW: {
      navigateFallback: null,
      // @vite-pwa/sveltekit v2 auto-appends `prerendered/**/*.{html,json}`; pure adapter-node SSR has no prerendered files.
      globStrict: false,
      globPatterns: ['client/**/*.{js,css,ico,png,svg,webp,woff,woff2,webmanifest}'],
      runtimeCaching: [
        {
          urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
          handler: 'NetworkOnly'
        },
        {
          urlPattern: ({ request, url }) =>
            request.mode === 'navigate' &&
            !url.pathname.startsWith('/api/') &&
            url.pathname !== '/login',
          handler: 'NetworkFirst',
          options: {
            cacheName: 'six-months-pages',
            networkTimeoutSeconds: 3,
            cacheableResponse: {
              statuses: [200]
            }
          }
        }
      ]
    },
    kit: {
      includeVersionFile: true
    }
  });

export default defineConfig({
  plugins: [process.env.VITEST ? sveltekit(kitConfig) : pwaPlugins()],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['tests/**/*.{test,spec}.{js,ts}'],
          exclude: ['tests/**/*.svelte.{test,spec}.{js,ts}']
        }
      }
    ]
  }
});
