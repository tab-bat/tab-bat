// The one place that knows the URLs. A page exists in every language under its own slug;
// '' is the language's home page. Add a page here first, then its files in src/pages/<lang>/.
export const languages = ['en', 'de'] as const;
export type Language = (typeof languages)[number];
export const defaultLanguage: Language = 'en';

export const routes = {
  home: { en: '', de: '' },
  features: { en: 'features', de: 'funktionen' },
  // The news of each milestone, from the extension's news.ts.
  news: { en: 'news', de: 'neuigkeiten' },
  // The extension's privacy policy (the store listings link here).
  privacy: { en: 'privacy', de: 'datenschutz' },
  // Tests, coverage and code per release (docs/stats/history.json).
  stats: { en: 'stats', de: 'statistik' },
  legalNotice: { en: 'legal-notice', de: 'impressum' },
  // The privacy statement of this website.
  sitePrivacy: { en: 'site-privacy', de: 'datenschutz-website' },
} as const satisfies Record<string, Record<Language, string>>;

export type RouteKey = keyof typeof routes;

/** Pages with "noindex": kept out of search engines and out of the sitemap. */
export const noindexRoutes: RouteKey[] = ['legalNotice', 'sitePrivacy'];

export function pathFor(route: RouteKey, lang: Language): string {
  const slug = routes[route][lang];
  return slug === '' ? `/${lang}/` : `/${lang}/${slug}/`;
}

export function otherLanguage(lang: Language): Language {
  return lang === 'en' ? 'de' : 'en';
}
