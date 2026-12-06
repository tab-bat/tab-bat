/**
 * The texts the website (`website/`, decision 0022) takes from the extension's side of the
 * repository, and from which commit. `website/scripts/texts.mjs` writes them into the
 * website's sources before a build (`npm run texts` there); the rules are here, with their
 * tests, and the CI scope and the deploy workflow use the same list.
 *
 * Which commit: a production build takes the newest release tag (`v*`), because the website
 * describes the version users can get, not what `main` already holds; a QA build takes its own
 * commit (the next version's texts); a local build takes the working tree as it is.
 */
import { NOTHING_TO_SHOW } from './news-nothing.ts';

/** A text of the extension that the website shows. */
export interface WebsiteText {
  /** The file in the repository. */
  source: string;
  /** Where the website reads it, relative to `website/`; ignored by git there. */
  target: string;
  /** The website's page that shows it, for links between the texts. */
  page: string;
}

/**
 * The extension's Markdown texts the website shows. A page that shows another one (FEATURES.md,
 * the help, the changelog) adds it here, and with it to the CI scope and the deploy's paths;
 * the news are `WEBSITE_NEWS`.
 */
export const WEBSITE_TEXTS: readonly WebsiteText[] = [
  { source: 'docs/PRIVACY.md', target: 'src/content/privacy/en.md', page: '/en/privacy/' },
  { source: 'docs/PRIVACY.de.md', target: 'src/content/privacy/de.md', page: '/de/datenschutz/' },
];

/**
 * The news of each milestone (decision 0020), which the website's page "What is new" shows.
 * Read from the same commit as the other texts and written as JSON by `websiteNews`; only this
 * file, never the developer menu's sample news.
 */
export const WEBSITE_NEWS = {
  source: 'src/lib/i18n/messages/news.ts',
  target: 'src/content/news.json',
} as const;

/** The languages of the website. */
export const WEBSITE_LANGUAGES = ['en', 'de'] as const;
export type WebsiteLanguage = (typeof WEBSITE_LANGUAGES)[number];

/** One piece of news as the website shows it. */
export interface WebsiteNewsEntry {
  title: string;
  text: string;
  /** The part of the extension's help it is about; the website links its own section. */
  help?: string;
  /** Only in this browser. */
  only?: 'chrome' | 'firefox';
}

/** A milestone's news on the website: "1.1", its heading ("Version 1.1") and its entries. */
export interface WebsiteMilestone {
  milestone: string;
  heading: string;
  entries: WebsiteNewsEntry[];
}

/** The news in one language: the extension's name for them and the milestones, newest first. */
export interface WebsiteNewsText {
  label: string;
  milestones: WebsiteMilestone[];
}

/** What `npm run texts` writes for the page "What is new". */
export interface WebsiteNews {
  /** Which file and commit it was read from, for a reader of the JSON. */
  from: string;
  languages: Record<WebsiteLanguage, WebsiteNewsText>;
}

/**
 * What news.ts may import, as files written beside it when `npm run texts` runs it under Node
 * (paths relative to the folder that stands for `src/lib/`): `defineMessages` giving back the
 * messages of every language, and `NOTHING_TO_SHOW` from `../../news`. Imports of types only
 * are stripped; any other import fails there, loudly. Extensionless files are ES modules in a
 * folder with `"type": "module"`, as news.ts imports them without an extension.
 */
export const NEWS_STAND_INS: Readonly<Record<string, string>> = {
  'package.json': '{ "type": "module" }\n',
  'i18n/define': 'export const defineMessages = (messages) => messages;\n',
  news: `export const NOTHING_TO_SHOW = ${JSON.stringify(NOTHING_TO_SHOW)};\n`,
};

/** Where news.ts goes in that folder. */
export const NEWS_MODULE = 'i18n/messages/news.ts';

const MILESTONE = /^(\d{1,6})\.(\d{1,6})$/;

/**
 * The news as the website shows them, from the messages of news.ts (its default export, each
 * language's texts): every milestone with news, newest first, with all its entries (those of
 * one browser keep their mark); a milestone with nothing to show, or an empty list, is left out. Anything not in
 * the shape news.ts has fails, so that a changed file stops the build instead of showing less.
 */
export function websiteNews(messages: unknown, from: string): WebsiteNews {
  const languages = {} as Record<WebsiteLanguage, WebsiteNewsText>;
  for (const language of WEBSITE_LANGUAGES) {
    const texts = field(messages, language, 'news');
    const label = field(texts, 'label', language);
    if (typeof label !== 'string') throw new Error(`news: ${language}.label is not a text`);
    const version = field(texts, 'version', language);
    if (typeof version !== 'function') throw new Error(`news: ${language}.version is no function`);
    const catalog = field(texts, 'milestones', language);
    if (typeof catalog !== 'object' || catalog === null) {
      throw new Error(`news: ${language}.milestones is not an object`);
    }
    const milestones: WebsiteMilestone[] = [];
    for (const [milestone, news] of Object.entries(catalog)) {
      if (!MILESTONE.test(milestone)) throw new Error(`news: "${milestone}" is not a milestone`);
      if (news === NOTHING_TO_SHOW) continue;
      if (!Array.isArray(news)) throw new Error(`news: ${language} ${milestone} is not a list`);
      // An empty list shows nothing, as in the extension (`allNews`).
      if (news.length === 0) continue;
      const heading: unknown = version(milestone);
      if (typeof heading !== 'string') throw new Error(`news: ${language}.version gives no text`);
      milestones.push({
        milestone,
        heading,
        entries: news.map((entry, i) => newsEntry(entry, `${language} ${milestone} #${i + 1}`)),
      });
    }
    languages[language] = {
      label,
      milestones: milestones.sort((a, b) => compareMilestones(b.milestone, a.milestone)),
    };
  }
  return { from, languages };
}

/** One entry, checked and with only the fields the website shows. */
function newsEntry(entry: unknown, where: string): WebsiteNewsEntry {
  const { title, text, help, only } = (entry ?? {}) as Record<string, unknown>;
  if (typeof title !== 'string' || typeof text !== 'string') {
    throw new Error(`news: ${where} has no title or text`);
  }
  if (help !== undefined && typeof help !== 'string') throw new Error(`news: ${where} help`);
  if (only !== undefined && only !== 'chrome' && only !== 'firefox') {
    throw new Error(`news: ${where} only "${String(only)}"`);
  }
  return {
    title,
    text,
    ...(help === undefined ? {} : { help }),
    ...(only === undefined ? {} : { only }),
  };
}

/** A field of an object, or a failure that names what is missing. */
function field(value: unknown, key: string, where: string): unknown {
  // Own fields only: a name every object inherits ("constructor") is not a field of news.ts.
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) {
    throw new Error(`news: ${where} has no "${key}"`);
  }
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

/** Compares two milestones ("1.10" after "1.9") as numbers. */
function compareMilestones(a: string, b: string): number {
  const [, a1, a2] = MILESTONE.exec(a)!;
  const [, b1, b2] = MILESTONE.exec(b)!;
  return Number(a1) - Number(b1) || Number(a2) - Number(b2);
}

/**
 * The statistics the website's page "Statistics" shows: one snapshot per release
 * (`scripts/stats.mjs`). `website/scripts/texts.mjs` checks the file and writes it into the
 * website's sources, always from the working tree, never from a tag: the history holds only
 * released versions anyway, and the tags made before it existed do not have it.
 */
export const WEBSITE_STATS = {
  source: 'docs/stats/history.json',
  target: 'src/content/stats/history.json',
} as const;

/**
 * Files of the extension the website's checks read from the working tree: its glossary check
 * holds the pages to the extension's glossary and exceptions. A newer glossary only makes
 * words stricter, so it is never taken from a tag.
 */
const WEBSITE_CHECK_INPUTS = ['src/lib/i18n/GLOSSARY.md', 'src/lib/i18n/glossary-exceptions.json'];

/** This file: its rules decide what the website shows. */
const RULES = 'src/lib/website-texts.ts';

/**
 * The rules that check the statistics and work them out for the page (`websiteStats`), with
 * the modules they import: `website/scripts/texts.mjs` runs them for every build.
 */
const STATS_RULES = ['src/lib/stats.ts', 'src/lib/coverage-check.ts', 'src/lib/mutate-check.ts'];

/**
 * What a push must touch for the website to be deployed again (the `paths` of
 * `.github/workflows/website.yml`): the website, the texts and the statistics it shows and the
 * rules that make them, and the workflow itself.
 */
export const WEBSITE_DEPLOY_PATHS: readonly string[] = [
  'website/**',
  ...WEBSITE_TEXTS.map((text) => text.source),
  WEBSITE_NEWS.source,
  WEBSITE_STATS.source,
  RULES,
  ...STATS_RULES,
  '.github/workflows/website.yml',
];

/**
 * Whether a changed file calls for the website's checks in CI: anything under `website/`, a
 * text it shows, what its glossary check reads, these rules, and the workflows.
 */
export function isWebsiteInput(path: string): boolean {
  return (
    path.startsWith('website/') ||
    path.startsWith('.github/workflows/') ||
    path === RULES ||
    STATS_RULES.includes(path) ||
    WEBSITE_TEXTS.some((text) => text.source === path) ||
    path === WEBSITE_NEWS.source ||
    path === WEBSITE_STATS.source ||
    WEBSITE_CHECK_INPUTS.includes(path)
  );
}

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The newest release tag (`v1.10.0` after `v1.9.2`), or undefined when there is none. */
export function newestReleaseTag(tags: readonly string[]): string | undefined {
  let newest: { tag: string; parts: number[] } | undefined;
  for (const tag of tags.map((name) => name.trim())) {
    const match = RELEASE_TAG.exec(tag);
    if (match === null) continue;
    const parts = match.slice(1).map(Number);
    if (newest === undefined || compareParts(parts, newest.parts) > 0) newest = { tag, parts };
  }
  return newest?.tag;
}

/** Compares two versions as numbers, part by part. */
function compareParts(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The git ref to read the texts from, as `TEXTS_FROM` names it: empty for the working tree
 * (undefined), `release` for the newest release tag, anything else as a ref (`HEAD`).
 */
export function textsRef(from: string | undefined, tags: readonly string[]): string | undefined {
  const wanted = (from ?? '').trim();
  if (wanted === '') return undefined;
  if (wanted !== 'release') return wanted;
  const tag = newestReleaseTag(tags);
  if (tag === undefined) {
    throw new Error('No release tag (v1.2.3) to read the texts from: fetch the tags first.');
  }
  return tag;
}

const REPOSITORY = 'https://github.com/tab-bat/tab-bat/blob/';

/**
 * A text as the website shows it: its first heading dropped (the page writes its own), its
 * links to the other texts pointing to their pages on the website, and its other relative
 * links to the file on GitHub at `linkRef` (the tag or commit it was read from, `main` for
 * the working tree).
 */
export function websiteMarkdown(
  text: WebsiteText,
  markdown: string,
  from: { label: string; linkRef: string },
): string {
  const dir = text.source.slice(0, text.source.lastIndexOf('/') + 1);
  const body = markdown
    .replace(/\r\n/g, '\n')
    .replace(/^# .*\n+/, '')
    .replace(
      /\]\((?!https?:|#|mailto:|\/)([^)#]+)(#[^)]*)?\)/g,
      (_all, target: string, anchor: string | undefined) => {
        const resolved = normalize(dir + target);
        const page = WEBSITE_TEXTS.find((other) => other.source === resolved)?.page;
        if (page !== undefined) return `](${page}${anchor ?? ''})`;
        return `](${REPOSITORY}${from.linkRef}/${resolved}${anchor ?? ''})`;
      },
    );
  return (
    `<!-- ${text.source} from ${from.label}, written by "npm run texts" (website/scripts/texts.mjs). ` +
    'Not edited here and not in git. -->\n\n' +
    body
  );
}

/** A relative path with `.` and `..` resolved (`docs/../SECURITY.md` → `SECURITY.md`). */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}
