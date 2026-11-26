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
  'src/lib/i18n/GLOSSARY.md',
  ...['docs', 'docs/decisions'].flatMap((dir) =>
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
    expect(FILES.length).toBeGreaterThan(80);
  });

  it.each(FILES)('%s', (file) => {
    expect(brokenLinks(file, readFileSync(file, 'utf8'))).toEqual([]);
  });
});
