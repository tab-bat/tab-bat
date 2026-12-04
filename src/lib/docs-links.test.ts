import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The documents link to each other by relative paths; a file renamed or renumbered left a
 * link to a decision that was another one. Every relative link of the Markdown files leads
 * to a file, and its anchor to a heading there.
 */
const FILES = [
  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'CHANGELOG.md',
  'CLAUDE.md',
  'server/README.md',
  'website/README.md',
  'website/CLAUDE.md',
  'src/lib/i18n/GLOSSARY.md',
  ...['docs', 'docs/decisions', 'docs/store'].flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${dir}/${name}`),
  ),
].filter((file) => existsSync(file));

/** The text without code (blocks and spans), where a bracket is not a link. */
const prose = (text: string) => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

/** A heading as GitHub makes its anchor: lower case, punctuation dropped, spaces to hyphens. */
const anchorOf = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

function anchors(file: string): Set<string> {
  const headings = readFileSync(file, 'utf8')
    .replace(/```[\s\S]*?```/g, '')
    .matchAll(/^#{1,6}\s+(.+)$/gm);
  return new Set([...headings].map((match) => anchorOf((match[1] ?? '').replace(/`/g, ''))));
}

/** The relative links of a file that lead nowhere. */
function brokenLinks(file: string, text: string): string[] {
  const broken: string[] = [];
  for (const match of prose(text).matchAll(/\]\(([^)\s]+)\)/g)) {
    const link = match[1] ?? '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
    const [path = '', anchor] = link.split('#');
    const target = path === '' ? file : normalize(join(dirname(file), decodeURIComponent(path)));
    if (!existsSync(target)) broken.push(`${file}: ${link} (no such file)`);
    else if (anchor && target.endsWith('.md') && !anchors(target).has(anchor)) {
      broken.push(`${file}: ${link} (no such heading)`);
    }
  }
  return broken;
}

describe('links between the documents', () => {
  it('makes anchors as GitHub does', () => {
    expect(anchorOf('1. Checks')).toBe('1-checks');
    expect(anchorOf('Checklist for changes')).toBe('checklist-for-changes');
    expect(anchorOf('What a storage location still sees')).toBe(
      'what-a-storage-location-still-sees',
    );
  });

  it('finds a link to a missing file and to a missing heading, not one in code', () => {
    const text = [
      '[gone](docs/decisions/0000-not-there.md)',
      '[no heading](docs/RELEASING.md#no-such-heading)',
      '[fine](docs/RELEASING.md#1-checks) [web](https://example.com/x.md)',
      '`[code](nowhere.md)`',
    ].join('\n');
    expect(brokenLinks('README.md', text)).toEqual([
      'README.md: docs/decisions/0000-not-there.md (no such file)',
      'README.md: docs/RELEASING.md#no-such-heading (no such heading)',
    ]);
  });

  it('reads the documents', () => {
    expect(FILES.length).toBeGreaterThan(25);
  });

  it.each(FILES)('%s', (file) => {
    expect(brokenLinks(file, readFileSync(file, 'utf8'))).toEqual([]);
  });
});

/** The decision files there are. */
const DECISIONS = readdirSync('docs/decisions').filter((name) => /^\d{4}-.+\.md$/.test(name));

/**
 * Mentions of a decision by number in any text: "decision 0007", "decisions 0013 and 0015"
 * (also across a wrapped comment line), `docs/decisions/0035` and a path with the file's
 * name. A decision merged into another file under another number left such mentions behind.
 */
function decisionMentions(text: string): { number: string; file?: string }[] {
  const found: { number: string; file?: string }[] = [];
  const lists = /\b[Dd]ecisions?(?:\s|\*|\/\/|#|\[)+(\d{4}(?:(?:,\s*|,?\s+and\s+)\[?\d{4})*)/g;
  for (const match of text.matchAll(lists)) {
    for (const number of (match[1] ?? '').match(/\d{4}/g) ?? []) found.push({ number });
  }
  for (const match of text.matchAll(/decisions\/(\d{4})(-[a-z0-9-]+\.md)?/g)) {
    const number = match[1] ?? '';
    found.push(match[2] ? { number, file: `${number}${match[2]}` } : { number });
  }
  return found;
}

/** The mentions in a text that name no decision file there is. */
function staleMentions(text: string, decisions: readonly string[]): string[] {
  return decisionMentions(text)
    .filter(({ number, file }) =>
      file ? !decisions.includes(file) : !decisions.some((name) => name.startsWith(`${number}-`)),
    )
    .map(({ number, file }) => file ?? number);
}

/** The tracked text files; this one holds made-up numbers on purpose. */
const TRACKED = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.(md|ts|mjs|cjs|js|svelte|ya?ml|json|css|html)$/.test(file))
  .filter((file) => file !== 'src/lib/docs-links.test.ts' && existsSync(file));

describe('mentions of a decision by number', () => {
  it('finds a number that has no file, in each form', () => {
    const word = 'decision';
    const text = [
      `see ${word} 0001 and ${word}s 0002, 0003 and 0004`,
      `a comment that ends with (${word}\n * 0005), a link ${word} [0006](x.md)`,
      `docs/${word}s/0007 and docs/${word}s/0008-old-name.md`,
    ].join('\n');
    expect(staleMentions(text, ['0001-one.md', '0004-four.md', '0008-new-name.md'])).toEqual([
      '0002',
      '0003',
      '0005',
      '0006',
      '0007',
      '0008-old-name.md',
    ]);
  });

  it('reads the tracked files', () => {
    expect(TRACKED.length).toBeGreaterThan(200);
    expect(DECISIONS.length).toBeGreaterThan(10);
  });

  it('names only decisions there are, in every tracked file', () => {
    const stale = TRACKED.flatMap((file) =>
      staleMentions(readFileSync(file, 'utf8'), DECISIONS).map((mention) => `${file}: ${mention}`),
    );
    expect(stale).toEqual([]);
  });
});
