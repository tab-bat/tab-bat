import type { Language } from './routes';

// Interface texts shared by all pages. Page content lives in src/content/ and the page
// components. Terms follow the extension's glossary (see README.md, "Terms").
export const ui = {
  en: {
    'site.description':
      'Tab-Bat is a browser extension for Chrome and Firefox that shows all windows and tabs as one tree and keeps the windows you close.',
    'skip.toContent': 'Skip to content',
    'nav.main': 'Main',
    'nav.features': 'Features',
    'nav.news': 'What is new',
    'nav.privacy': 'Privacy',
    'nav.sync': 'Sync',
    'nav.download': 'Download',
    'nav.source': 'Source code',
    'nav.footer': 'Legal',
    'nav.legalNotice': 'Legal notice',
    'nav.sitePrivacy': 'Privacy of this website',
    'nav.stats': 'Statistics',
    'lang.label': 'Language',
    'footer.licence': 'Tab-Bat is open source under AGPL-3.0-or-later.',
    'og.imageAlt':
      'Tab-Bat: all your windows and tabs as one tree. Beside it the tree with open windows, nested tabs and saved windows.',
    'placeholder.note': 'This page is not written yet.',
    'imprint.missing':
      'The contact details are filled in when the website is built for deployment.',
  },
  de: {
    'site.description':
      'Tab-Bat ist eine Browser-Erweiterung für Chrome und Firefox, die alle Fenster und Tabs als einen Baum zeigt und geschlossene Fenster aufhebt.',
    'skip.toContent': 'Zum Inhalt springen',
    'nav.main': 'Hauptnavigation',
    'nav.features': 'Funktionen',
    'nav.news': 'Neuigkeiten',
    'nav.privacy': 'Datenschutz',
    'nav.sync': 'Abgleich',
    'nav.download': 'Download',
    'nav.source': 'Quellcode',
    'nav.footer': 'Rechtliches',
    'nav.legalNotice': 'Impressum',
    'nav.sitePrivacy': 'Datenschutz dieser Website',
    'nav.stats': 'Statistik',
    'lang.label': 'Sprache',
    'footer.licence': 'Tab-Bat ist Open Source unter AGPL-3.0-or-later.',
    'og.imageAlt':
      'Tab-Bat: alle Fenster und Tabs als ein Baum. Daneben der Baum mit offenen Fenstern, verschachtelten Tabs und gespeicherten Fenstern.',
    'placeholder.note': 'Diese Seite ist noch nicht geschrieben.',
    'imprint.missing':
      'Die Kontaktdaten werden eingesetzt, wenn die Website für die Veröffentlichung gebaut wird.',
  },
} as const satisfies Record<Language, Record<string, string>>;

export type UiKey = keyof (typeof ui)['en'];

export function useTranslations(lang: Language) {
  return (key: UiKey): string => ui[lang][key];
}

export const languageNames: Record<Language, string> = { en: 'English', de: 'Deutsch' };
