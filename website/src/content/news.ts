import type { Language } from '../i18n/routes';
import { features } from './features';
import written from './news.json';

// The page "What is new". The news themselves are not written here: they are the extension's
// src/lib/i18n/messages/news.ts, written into src/content/news.json by "npm run texts" from
// the commit the build is for (README.md, "Texts from the extension"). Only the words around
// them are the website's.

/** One piece of news, as src/lib/website-texts.ts writes it. */
export interface NewsEntry {
  title: string;
  text: string;
  /** The part of the extension's help it is about. */
  help?: string;
  /** Only in this browser. */
  only?: 'chrome' | 'firefox';
}

/** A milestone's news: "1.1", its heading ("Version 1.1") and its entries. */
export interface Milestone {
  milestone: string;
  heading: string;
  entries: NewsEntry[];
}

interface NewsJson {
  from: string;
  languages: Record<Language, { label: string; milestones: Milestone[] }>;
}

const news = written as NewsJson;

/** The news in a language: the extension's name for them and the milestones, newest first. */
export function newsIn(lang: Language): { label: string; milestones: Milestone[] } {
  return news.languages[lang];
}

/**
 * The section of the features page a part of the extension's help is about (the help's parts
 * are HELP_PARTS in src/lib/help-links.ts). A part without a section here gets no link.
 */
const sectionForHelp: Record<string, string> = {
  states: 'closing',
  controls: 'working',
  search: 'finding',
  'quick-list': 'finding',
  private: 'private',
  'tab-by-tab': 'opening',
  groups: 'tree',
  notes: 'working',
  // The help's part "lists" is about lists and storage locations; most of its news are about
  // storage locations and sync.
  lists: 'sync',
  copy: 'working',
  safety: 'backups',
  shortcuts: 'working',
};

/** The features page's section a piece of news links to, or undefined. */
export function sectionFor(
  entry: NewsEntry,
  lang: Language,
): { id: string; title: string } | undefined {
  const id = entry.help === undefined ? undefined : sectionForHelp[entry.help];
  if (id === undefined) return undefined;
  const section = features[lang].sections.find((s) => s.id === id);
  // A renamed section would leave a dead link: the build fails instead.
  if (section === undefined) throw new Error(`news: the features page has no section "${id}"`);
  return { id: section.id, title: section.title };
}

export interface NewsText {
  description: string;
  lead: string;
  patches: string;
  changelog: string;
  only: Record<'chrome' | 'firefox', string>;
  /** The same after a title in the home page's line. */
  onlyIn: Record<'chrome' | 'firefox', string>;
  /** The link to a section of the features page. */
  more: (section: string) => string;
  /** The home page's line: "New in 1.1:". */
  newIn: (milestone: string) => string;
  /** After the first titles: how many more there are. */
  andMore: (more: number) => string;
  /** The link to the page. */
  allNews: string;
}

export const newsText: Record<Language, NewsText> = {
  en: {
    description:
      'What each version of Tab-Bat brought, newest first: the news Tab-Bat itself shows after an update.',
    lead: 'What each version of Tab-Bat brought, newest first: the same news Tab-Bat shows once after an update, and at any time on its settings page “What is new”.',
    patches: 'Versions that only fix something have no news of their own.',
    changelog: 'Every change is in the changelog.',
    only: { chrome: 'Only in Chrome', firefox: 'Only in Firefox' },
    onlyIn: { chrome: 'only in Chrome', firefox: 'only in Firefox' },
    more: (section) => `Features: ${section}`,
    newIn: (milestone) => `New in ${milestone}:`,
    andMore: (more) => `and ${more} more.`,
    allNews: 'All news',
  },
  de: {
    description:
      'Was jede Version von Tab-Bat gebracht hat, die neueste zuerst: die Neuigkeiten, die Tab-Bat selbst nach einem Update zeigt.',
    lead: 'Was jede Version von Tab-Bat gebracht hat, die neueste zuerst: dieselben Neuigkeiten, die Tab-Bat nach einem Update einmal zeigt, und jederzeit auf seiner Einstellungsseite „Neuigkeiten“.',
    patches: 'Versionen, die nur etwas beheben, haben keine eigenen Neuigkeiten.',
    changelog: 'Jede Änderung steht im Changelog.',
    only: { chrome: 'Nur in Chrome', firefox: 'Nur in Firefox' },
    onlyIn: { chrome: 'nur in Chrome', firefox: 'nur in Firefox' },
    more: (section) => `Funktionen: ${section}`,
    newIn: (milestone) => `Neu in ${milestone}:`,
    andMore: (more) => `und ${more} weitere.`,
    allNews: 'Alle Neuigkeiten',
  },
};
