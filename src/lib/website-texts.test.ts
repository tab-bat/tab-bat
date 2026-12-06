import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textsIn } from './i18n/define';
import devMenuMessages from './i18n/messages/devMenu';
import newsMessages from './i18n/messages/news';
import { allNews, NOTHING_TO_SHOW, type NewsCatalog } from './news';
import { parseHistory } from './stats.ts';
import {
  isWebsiteInput,
  newestReleaseTag,
  textsRef,
  WEBSITE_DEPLOY_PATHS,
  WEBSITE_LANGUAGES,
  WEBSITE_NEWS,
  WEBSITE_STATS,
  WEBSITE_TEXTS,
  websiteMarkdown,
  websiteNews,
} from './website-texts.ts';

const [english, german] = WEBSITE_TEXTS;

describe('the newest release tag', () => {
  it('compares versions as numbers, not as text', () => {
    expect(newestReleaseTag(['v1.9.2', 'v1.10.0', 'v1.2.0'])).toBe('v1.10.0');
    expect(newestReleaseTag(['v2.0.0', 'v1.99.99'])).toBe('v2.0.0');
    expect(newestReleaseTag(['v1.1.0', 'v1.1.10', 'v1.1.9'])).toBe('v1.1.10');
  });

  it('takes only plain release tags', () => {
    expect(newestReleaseTag(['v1.0.0', 'v9.0.0-rc.1', 'server-v3.0.0', 'v2', ' v1.1.0\r'])).toBe(
      'v1.1.0',
    );
    expect(newestReleaseTag(['', 'nightly'])).toBeUndefined();
    expect(newestReleaseTag([])).toBeUndefined();
  });
});

describe('where the texts come from', () => {
  it('is the working tree when nothing is named', () => {
    expect(textsRef(undefined, ['v1.0.0'])).toBeUndefined();
    expect(textsRef('  ', ['v1.0.0'])).toBeUndefined();
  });

  it('is the newest release tag for production', () => {
    expect(textsRef('release', ['v1.0.0', 'v1.1.0'])).toBe('v1.1.0');
  });

  it('fails for production without a release tag, never takes the branch instead', () => {
    expect(() => textsRef('release', ['main'])).toThrow('No release tag');
  });

  it('is the named ref for QA', () => {
    expect(textsRef('HEAD', [])).toBe('HEAD');
  });
});

describe('a text on the website', () => {
  const from = { label: 'v1.1.0', linkRef: 'v1.1.0' };

  it('drops the first heading and says where it comes from', () => {
    const page = websiteMarkdown(english!, '# Privacy\n\nText.\n', from);
    expect(page).toBe(
      '<!-- docs/PRIVACY.md from v1.1.0, written by "npm run texts" (website/scripts/texts.mjs). ' +
        'Not edited here and not in git. -->\n\nText.\n',
    );
  });

  it('links the other text to its page, other files to GitHub at the ref', () => {
    const page = websiteMarkdown(
      german!,
      '# Datenschutz\r\n\r\n[English](PRIVACY.md#top), [0015](decisions/0015-permissions-privacy.md#a), ' +
        '[SECURITY](../SECURITY.md), [web](https://example.org/), [here](#here), [mail](mailto:a@b)\n',
      from,
    );
    expect(page).toContain('[English](/en/privacy/#top)');
    expect(page).toContain(
      '[0015](https://github.com/tab-bat/tab-bat/blob/v1.1.0/docs/decisions/0015-permissions-privacy.md#a)',
    );
    expect(page).toContain(
      '[SECURITY](https://github.com/tab-bat/tab-bat/blob/v1.1.0/SECURITY.md)',
    );
    expect(page).toContain('[web](https://example.org/)');
    expect(page).toContain('[here](#here)');
    expect(page).toContain('[mail](mailto:a@b)');
    expect(page).not.toContain('\r');
    expect(page).not.toContain('# Datenschutz');
  });
});

describe('what concerns the website', () => {
  it('is the website, its texts, its glossary, these rules and the workflows', () => {
    for (const path of [
      'website/src/pages/en/index.astro',
      'website/package-lock.json',
      'docs/PRIVACY.md',
      'docs/PRIVACY.de.md',
      'src/lib/i18n/messages/news.ts',
      'docs/stats/history.json',
      'src/lib/i18n/GLOSSARY.md',
      'src/lib/i18n/glossary-exceptions.json',
      'src/lib/website-texts.ts',
      'src/lib/stats.ts',
      'src/lib/coverage-check.ts',
      'src/lib/mutate-check.ts',
      '.github/workflows/ci.yml',
    ]) {
      expect(isWebsiteInput(path), path).toBe(true);
    }
    for (const path of ['src/lib/tree/tree.ts', 'docs/RELEASING.md', 'README.md', 'websites.md']) {
      expect(isWebsiteInput(path), path).toBe(false);
    }
  });

  it('deploys on a change of the website, its texts or their rules', () => {
    expect(WEBSITE_DEPLOY_PATHS).toEqual([
      'website/**',
      'docs/PRIVACY.md',
      'docs/PRIVACY.de.md',
      'src/lib/i18n/messages/news.ts',
      'docs/stats/history.json',
      'src/lib/website-texts.ts',
      'src/lib/stats.ts',
      'src/lib/coverage-check.ts',
      'src/lib/mutate-check.ts',
      '.github/workflows/website.yml',
    ]);
  });

  it('is what the deploy workflow watches', () => {
    // The workflow cannot import the list: its `paths` are written out and must stay equal.
    const workflow = readFileSync('.github/workflows/website.yml', 'utf8');
    const paths = /^ {4}paths:\n((?: {6}- .*\n)+)/m.exec(workflow)?.[1] ?? '';
    const listed = paths
      .split('\n')
      .filter(Boolean)
      .map((line) => line.replace(/^ {6}- /, '').replace(/^'(.*)'$/, '$1'));
    expect(listed).toEqual(WEBSITE_DEPLOY_PATHS);
  });

  it('are files that exist', () => {
    for (const text of WEBSITE_TEXTS) {
      expect(readFileSync(text.source, 'utf8').length, text.source).toBeGreaterThan(100);
    }
  });

  it('has a history of statistics the website can read, one entry per release', () => {
    const history = parseHistory(readFileSync(WEBSITE_STATS.source, 'utf8'));
    const versions = history.releases.map((entry) => entry.version);
    expect(versions.length).toBeGreaterThan(0);
    expect(new Set(versions).size).toBe(versions.length);
  });
});

describe('the news on the website', () => {
  const version = (milestone: string) => `Version ${milestone}`;
  const language = (milestones: Record<string, unknown>) => ({
    label: 'What is new',
    version,
    milestones,
  });
  const both = (milestones: Record<string, unknown>) => ({
    en: language(milestones),
    de: language(milestones),
  });

  it('shows every milestone with news, newest first, as numbers', () => {
    const news = websiteNews(
      both({
        '1.9': [{ title: 'Nine', text: 'A nine.' }],
        '1.10': [{ title: 'Ten', text: 'A ten.' }],
        '1.2': [{ title: 'Two', text: 'A two.' }],
      }),
      'news.ts from the working tree',
    );
    expect(news.from).toBe('news.ts from the working tree');
    expect(news.languages.en.label).toBe('What is new');
    expect(news.languages.en.milestones.map((m) => m.milestone)).toEqual(['1.10', '1.9', '1.2']);
    expect(news.languages.de.milestones[0]?.heading).toBe('Version 1.10');
  });

  it('leaves out a milestone with nothing to show, or with an empty list', () => {
    const news = websiteNews(
      both({ '1.0': NOTHING_TO_SHOW, '1.1': [{ title: 'One', text: 'A one.' }], '1.2': [] }),
      'x',
    );
    expect(news.languages.en.milestones.map((m) => m.milestone)).toEqual(['1.1']);
  });

  it('runs news.ts under Node with its stand-ins, NOTHING_TO_SHOW included', () => {
    // The way texts.mjs runs it: a copy of news.ts that marks a milestone with the constant.
    const source = readFileSync(WEBSITE_NEWS.source, 'utf8')
      .replace(
        /^import type \{ MilestoneNews, NewsEntry \} from '\.\.\/\.\.\/news';$/m,
        "import { NOTHING_TO_SHOW, type MilestoneNews, type NewsEntry } from '../../news';",
      )
      .replaceAll('    milestones: {\n', "    milestones: {\n      '1.0': NOTHING_TO_SHOW,\n");
    expect(source).toContain("'1.0': NOTHING_TO_SHOW");
    expect(source).toContain('import { NOTHING_TO_SHOW');
    // In a Node of its own, as `npm run texts` runs: not through Vitest's module loader.
    const script = new URL('../../website/scripts/news-messages.mjs', import.meta.url);
    const rules = new URL('./website-texts.ts', import.meta.url);
    const run = `import { readFileSync } from 'node:fs';
      import { newsMessages } from ${JSON.stringify(script.href)};
      import { websiteNews } from ${JSON.stringify(rules.href)};
      const messages = await newsMessages(readFileSync(0, 'utf8'));
      process.stdout.write(JSON.stringify({
        marked: messages.en.milestones['1.0'],
        shown: websiteNews(messages, 'x').languages.en.milestones.map((m) => m.milestone),
      }));`;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', run], {
      input: source,
      encoding: 'utf8',
    });
    const { marked, shown } = JSON.parse(output) as { marked: unknown; shown: string[] };
    expect(marked).toBe(NOTHING_TO_SHOW);
    // The marked milestone is left out; the others stay, whichever milestones news.ts has.
    expect(shown).not.toContain('1.0');
    expect(shown).toContain('1.1');
  });

  it('keeps the entries of one browser, marked, and only the fields it shows', () => {
    const news = websiteNews(
      both({
        '1.1': [
          { title: 'All', text: 'Everywhere.', help: 'controls', extra: 'dropped' },
          { title: 'Firefox', text: 'Only there.', only: 'firefox' },
        ],
      }),
      'x',
    );
    expect(news.languages.en.milestones[0]?.entries).toEqual([
      { title: 'All', text: 'Everywhere.', help: 'controls' },
      { title: 'Firefox', text: 'Only there.', only: 'firefox' },
    ]);
  });

  it('fails on anything not in the shape of news.ts, instead of showing less', () => {
    expect(() => websiteNews({ en: language({}) }, 'x')).toThrow(/"de"/);
    expect(() => websiteNews(both({ next: [] }), 'x')).toThrow(/not a milestone/);
    expect(() => websiteNews(both({ '1.1': 'soon' }), 'x')).toThrow(/not a list/);
    expect(() => websiteNews(both({ '1.1': [{ title: 'No text' }] }), 'x')).toThrow(/no title/);
    expect(() =>
      websiteNews(both({ '1.1': [{ title: 'A', text: 'B', only: 'edge' }] }), 'x'),
    ).toThrow(/only "edge"/);
    expect(() =>
      websiteNews({ en: { ...language({}), version: 'Version' }, de: language({}) }, 'x'),
    ).toThrow(/version/);
  });

  it('shows the extension’s news, the same as its full list, and no sample news', () => {
    const messages = Object.fromEntries(
      WEBSITE_LANGUAGES.map((lang) => [lang, textsIn(newsMessages, lang)]),
    );
    const news = websiteNews(messages, 'x');
    for (const lang of WEBSITE_LANGUAGES) {
      const catalog: NewsCatalog = textsIn(newsMessages, lang).milestones;
      const shown = news.languages[lang].milestones;
      // The extension's list for one browser is the website's without the other browser's.
      for (const browser of ['chrome', 'firefox'] as const) {
        expect(
          shown
            .map((m) => ({
              milestone: m.milestone,
              entries: m.entries.filter((e) => !e.only || e.only === browser),
            }))
            .filter((m) => m.entries.length > 0)
            .map((m) => [m.milestone, m.entries.map((e) => e.title)]),
        ).toEqual(
          allNews(catalog, browser).map((m) => [m.milestone, m.entries.map((e) => e.title)]),
        );
      }
      const samples = Object.values(textsIn(devMenuMessages, lang).sampleNews).flatMap((m) =>
        m === NOTHING_TO_SHOW ? [] : m.map((e) => e.title),
      );
      const titles = shown.flatMap((m) => m.entries.map((e) => e.title));
      expect(samples.length).toBeGreaterThan(0);
      for (const sample of samples) expect(titles).not.toContain(sample);
    }
  });

  it('is read from a file that exists', () => {
    expect(readFileSync(WEBSITE_NEWS.source, 'utf8')).toContain('milestones');
  });
});
