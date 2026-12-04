import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { fileURLToPath } from 'node:url';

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
    // The website's own tsconfig. Without it, the bundler also looks at the repository's
    // tsconfig.json one folder up, which extends .wxt/tsconfig.json: that file only exists
    // after an install in the repository's root, so a build of website/ alone (CI, a fresh
    // clone) failed with "Tsconfig not found".
    tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url)),
    build: {
      assetsInlineLimit: 0,
    },
  },
});
