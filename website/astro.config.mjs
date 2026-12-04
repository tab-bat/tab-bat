import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const site = 'https://tab-bat.com';

// Kept out of the sitemap: the root page only redirects by language, and the pages with
// "noindex" (noindexRoutes in src/i18n/routes.ts) must not be offered to search engines.
const notInSitemap = new Set(
  ['/', '/en/legal-notice/', '/de/impressum/', '/en/site-privacy/', '/de/datenschutz-website/'].map(
    (path) => site + path,
  ),
);

// tab-bat.com is the one canonical host; tab-bat.de redirects to /de/ (nginx/default.conf).
export default defineConfig({
  site,
  trailingSlash: 'always',
  integrations: [
    sitemap({
      filter: (page) => !notInSitemap.has(page),
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en', de: 'de' },
      },
    }),
  ],
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'de'],
    routing: {
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
    },
  },
  build: {
    // No inline styles or scripts, so that the Content-Security-Policy in nginx
    // needs neither 'unsafe-inline' nor hashes.
    inlineStylesheets: 'never',
  },
  vite: {
    build: {
      assetsInlineLimit: 0,
    },
  },
});
