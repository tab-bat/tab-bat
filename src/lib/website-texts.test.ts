import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isWebsiteInput,
  newestReleaseTag,
  textsRef,
  WEBSITE_DEPLOY_PATHS,
  WEBSITE_TEXTS,
  websiteMarkdown,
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
      'src/lib/i18n/GLOSSARY.md',
      'src/lib/i18n/glossary-exceptions.json',
      'src/lib/website-texts.ts',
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
      'src/lib/website-texts.ts',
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
});
