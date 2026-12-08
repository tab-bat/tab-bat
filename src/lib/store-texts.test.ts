import { globSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import config from '../../wxt.config.ts';

/**
 * The store texts in docs/store/ and the privacy policy say the same as the manifest
 * (decision 0015, docs/store/README.md "What must match"): one justification per Chrome
 * permission, every Firefox permission in the notes for reviewers, the Firefox data
 * declaration as declared, every permission in PRIVACY.md and its German version
 * PRIVACY.de.md (with the same sections), and the summaries within the stores' limits.
 */

type Browser = 'chrome' | 'firefox';

interface Manifest {
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  browser_specific_settings?: { gecko?: { data_collection_permissions?: unknown } };
}

async function manifestOf(browser: Browser): Promise<Manifest> {
  const { manifest } = config;
  const env = { mode: 'production', command: 'build', browser, manifestVersion: 3 } as const;
  return (typeof manifest === 'function' ? await manifest(env) : await manifest) as Manifest;
}

/** Every permission and host permission of a manifest, fixed and optional. */
const permissionsOf = (manifest: Manifest) => [
  ...(manifest.permissions ?? []),
  ...(manifest.optional_permissions ?? []),
  ...(manifest.host_permissions ?? []),
  ...(manifest.optional_host_permissions ?? []),
];

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** The lines of a Markdown file from a heading up to the next heading of the same or a higher level. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return '';
  const level = /^#+/.exec(heading)?.[0].length ?? 1;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    const hashes = /^(#+)\s/.exec(line)?.[1];
    return hashes !== undefined && hashes.length <= level;
  });
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The names in backticks of the headings of one level in a text: "#### `tabs`" is tabs. */
const codeHeadings = (text: string, level: number) =>
  [...text.matchAll(new RegExp(`^${'#'.repeat(level)} \`([^\`]+)\`$`, 'gm'))].map(
    (match) => match[1],
  );

/** The first ```text block of a text. */
const textBlock = (text: string) => /```text\n([\s\S]*?)\n```/.exec(text)?.[1];

const manifests: Partial<Record<Browser, Manifest>> = {};
const manifest = (browser: Browser) => manifests[browser] ?? {};

beforeAll(async () => {
  manifests.chrome = await manifestOf('chrome');
  manifests.firefox = await manifestOf('firefox');
});

describe('store texts and the manifest', () => {
  it('reads the permissions of both manifests', () => {
    expect(permissionsOf(manifest('chrome'))).toContain('sidePanel');
    expect(permissionsOf(manifest('firefox'))).toContain('menus');
    expect(permissionsOf(manifest('firefox'))).toContain('<all_urls>');
  });

  it('finds the headings of a section, and only those', () => {
    const text = '## A\n### `x`\ntext\n### `y`\n## B\n### `z`';
    expect(codeHeadings(section(text, '## A'), 3)).toEqual(['x', 'y']);
    expect(section(text, '## C')).toBe('');
    expect(textBlock('### S\n\n```text\nhello\n```\n')).toBe('hello');
  });

  it('justifies every Chrome permission once, and no other', () => {
    // Each field of the Chrome dashboard takes at most 1000 characters.
    const justified = codeHeadings(
      section(read('docs/store/chrome-en.md'), '### Permission justifications'),
      4,
    );
    expect(new Set(justified).size).toBe(justified.length);
    expect([...justified].sort()).toEqual([...permissionsOf(manifest('chrome'))].sort());
    // Each one has its text to paste.
    for (const permission of justified) {
      const text = section(read('docs/store/chrome-en.md'), `#### \`${permission}\``);
      expect(textBlock(text)?.length, permission).toBeGreaterThan(40);
      expect(textBlock(text)?.length, permission).toBeLessThanOrEqual(1000);
    }
  });

  it('names every Firefox permission in the notes for reviewers', () => {
    const notes = textBlock(section(read('docs/store/firefox-en.md'), '## Notes for reviewers'));
    expect(notes).toBeDefined();
    for (const permission of permissionsOf(manifest('firefox'))) {
      expect(notes, permission).toContain(permission);
    }
  });

  it('describes the access to a storage location server as the privacy policy does', () => {
    // Tab-Bat asks for the server name with its scheme on any port, not for one address.
    const texts = {
      privacy: read('docs/PRIVACY.md'),
      chrome: read('docs/store/chrome-en.md'),
      firefox: textBlock(section(read('docs/store/firefox-en.md'), '## Notes for reviewers')),
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toMatch(/server name/);
      expect(text, name).toMatch(/on any (of its )?ports?\b/);
      expect(text, name).not.toMatch(/one (address|origin)\b/);
    }
  });

  it('keeps the notes for reviewers within the 3000 characters AMO takes', () => {
    const notes = textBlock(section(read('docs/store/firefox-en.md'), '## Notes for reviewers'));
    expect(notes?.length).toBeLessThanOrEqual(3000);
  });

  it('declares the Firefox data collection as the manifest does', () => {
    const declared =
      manifest('firefox').browser_specific_settings?.gecko?.data_collection_permissions;
    expect(declared).toBeDefined();
    expect(section(read('docs/store/firefox-en.md'), '## Data collection')).toContain(
      `\`${JSON.stringify(declared)}\``,
    );
  });

  it.each([
    ['docs/PRIVACY.md', '## Permissions'],
    ['docs/PRIVACY.de.md', '## Berechtigungen'],
  ])('names every permission of both manifests in %s', (file, heading) => {
    const table = section(read(file), heading);
    const all = new Set([
      ...permissionsOf(manifest('chrome')),
      ...permissionsOf(manifest('firefox')),
    ]);
    for (const permission of all) expect(table, permission).toContain(`\`${permission}\``);
  });

  it('keeps the German privacy statement in step with the English one', () => {
    /** How many headings of each level a Markdown text has, outside code blocks. */
    const levels = (text: string) => {
      const counts: Record<number, number> = {};
      for (const [, hashes = ''] of text.replace(/```[\s\S]*?```/g, '').matchAll(/^(#{1,6}) /gm)) {
        counts[hashes.length] = (counts[hashes.length] ?? 0) + 1;
      }
      return counts;
    };
    expect(levels('# A\n## B\n```\n## not\n```\n### C\n## D')).toEqual({ 1: 1, 2: 2, 3: 1 });
    expect(levels(read('docs/PRIVACY.de.md'))).toEqual(levels(read('docs/PRIVACY.md')));
    // Each links to the other.
    expect(read('docs/PRIVACY.md')).toContain('(PRIVACY.de.md)');
    expect(read('docs/PRIVACY.de.md')).toContain('(PRIVACY.md)');
  });

  it.each([
    ['docs/store/chrome-en.md', 132],
    ['docs/store/chrome-de.md', 132],
    ['docs/store/firefox-en.md', 250],
    ['docs/store/firefox-de.md', 250],
  ])('keeps the summary of %s within %i characters', (file, limit) => {
    const summary = textBlock(section(read(file), '### Summary'));
    expect(summary?.length).toBeGreaterThan(20);
    expect(summary?.length).toBeLessThanOrEqual(limit);
  });

  it('keeps the description in the package within the Chrome summary limit', () => {
    for (const language of ['en', 'de']) {
      const messages = JSON.parse(read(`public/_locales/${language}/messages.json`)) as {
        extDescription?: { message?: string };
      };
      const description = messages.extDescription?.message ?? '';
      expect(description.length, language).toBeGreaterThan(0);
      expect(description.length, language).toBeLessThanOrEqual(132);
    }
  });
});

describe('what the texts promise about the code', () => {
  it('reads no cookies: the permission `cookies` only passes containers', () => {
    const sources = globSync('src/**/*.{ts,svelte}').filter((file) => !file.endsWith('.test.ts'));
    expect(sources.length).toBeGreaterThan(50);
    const readers = sources.filter((file) => /\b(browser|chrome)\.cookies\b/.test(read(file)));
    expect(readers, 'the store texts and settings say "Tab-Bat reads no cookies"').toEqual([]);
  });
});
