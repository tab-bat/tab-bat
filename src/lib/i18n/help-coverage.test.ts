import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELP_FOR_SECTION, HELP_PARTS, type HelpPart } from '../help-links';
import { t } from './index';

/**
 * Help and documentation stay in step (CONTRIBUTING.md, checklist 12): every section of the
 * settings either links to the help or says why it does not, and every chapter of
 * docs/FEATURES.md names the part of the help that covers it. A new section or chapter is
 * unknown here, so this test fails until someone decides.
 *
 * Known gaps are listed, not failed: each is an `it.todo`, and a ratchet test fails
 * when a gap has been closed, so that the list only gets shorter.
 */

// --- The settings ---------------------------------------------------------------------------

const OPTIONS = 'src/entrypoints/options';

/** Every `<Section id="…">` of the settings page. */
function sectionIds(): string[] {
  const ids: string[] = [];
  const files = [
    ...readdirSync(OPTIONS).filter((name) => name.endsWith('.svelte')),
    ...readdirSync(`${OPTIONS}/pages`).map((name) => `pages/${name}`),
  ];
  for (const file of files) {
    const source = readFileSync(`${OPTIONS}/${file}`, 'utf8');
    for (const [, id] of source.matchAll(/<Section\b[^>]*?\bid="([^"]+)"/gs)) ids.push(id!);
  }
  return ids;
}

/** Sections that need no link to the help, and why. */
const NO_HELP_NEEDED: Record<string, string> = {
  'reset-settings': 'a button with its own confirmation, which says what it does',
  'start-over': 'a button with its own confirmation, which says what it does',
  'sync-webdav': 'inside "sync", which links to the help',
  'sync-local': 'inside "sync", which links to the help',
  server: 'inside "sync", which links to the help',
  'sync-key': 'inside "sync", which links to the help',
  'transfer-out': 'inside "take-along"',
  'transfer-in': 'inside "take-along"',
  'transfer-waiting': 'inside "also-sync"',
  appearance: 'theme, colors, labels and language: each option shows what it changes',
  window: 'autostart and the quick list, whose hints say what they do; docking inside links',
  'also-sync': 'the choice of what syncs; its introduction says what it does',
  'take-along': 'for moving settings by hand; its introduction and each part explain the steps',
  export: 'one button whose introduction says what it does',
};

/** Sections that still lack the link; a ratchet like the gaps below. */
const SECTION_GAPS: string[] = [];

describe('every section of the settings is decided', () => {
  const ids = sectionIds();

  it('finds the sections', () => {
    expect(ids.length).toBeGreaterThan(15);
  });

  it('each links to the help, needs none, or is a known gap', () => {
    const undecided = ids.filter(
      (id) =>
        !Object.hasOwn(HELP_FOR_SECTION, id) &&
        !Object.hasOwn(NO_HELP_NEEDED, id) &&
        !SECTION_GAPS.includes(id),
    );
    expect(undecided, 'add a link in HELP_FOR_SECTION, or a reason in NO_HELP_NEEDED').toEqual([]);
  });

  it('the lists name only sections that exist, each once', () => {
    const known = [
      ...Object.keys(HELP_FOR_SECTION),
      ...Object.keys(NO_HELP_NEEDED),
      ...SECTION_GAPS,
    ];
    expect(known.filter((id) => !ids.includes(id))).toEqual([]);
    expect(new Set(known).size).toBe(known.length);
  });

  it('a section that got its link leaves the list of gaps', () => {
    expect(SECTION_GAPS.filter((id) => Object.hasOwn(HELP_FOR_SECTION, id))).toEqual([]);
  });

  for (const id of SECTION_GAPS) it.todo(`the settings section "${id}" links to the help`);
});

// --- docs/FEATURES.md ------------------------------------------------------------------------

const features = readFileSync('docs/FEATURES.md', 'utf8');

/** The numbered chapters (`## 3. Working with the tree`) and the sections below them. */
const chapters = [...features.matchAll(/^## \d+\. (.+)$/gm)].map(([, title]) => title!);
const headings = [...features.matchAll(/^### (.+)$/gm)].map(([, title]) => title!);

/** The part of the help that covers a chapter, or why none does. */
const CHAPTERS: Record<string, HelpPart | { none: string }> = {
  Overview: { none: 'the introduction; the help starts with the states' },
  'The tree and its states': 'states',
  'Working with the tree': 'controls',
  'Opening and closing': 'controls',
  'Finding things': 'search',
  'Lists and devices': 'lists',
  'Private windows and private lists': 'private',
  'Storage locations and sync': 'lists',
  'Backups, import and export': 'safety',
  'Clean-up': 'states',
  'Appearance and windows': 'controls',
  'Privacy and permissions': 'bugs',
  'Browser differences': { none: 'what is Chrome only is said where the feature is' },
};

/**
 * Sections of FEATURES.md the help does not mention yet: the words that would show it does.
 * A ratchet: once the help has them, the test says to take the entry out.
 */
const FEATURE_GAPS: { heading: string; mentioned: RegExp }[] = [];

/** Sections of FEATURES.md the help covers, by the words that show it; they must stay. */
const FEATURES_COVERED: { heading: string; mentioned: RegExp }[] = [
  { heading: 'Search in your own words', mentioned: /own words/i },
  { heading: 'Search the text of pages', mentioned: /text of (the )?pages|page text/i },
  { heading: 'Export and import', mentioned: /Outliner/i },
  { heading: 'Open, saved and archive', mentioned: /link open windows/i },
  { heading: 'Quick list', mentioned: /quick list at the toolbar icon/i },
];

/** Everything the English help says, as one text. */
function helpText(): string {
  const parts: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(visit);
  };
  visit(t.help);
  return parts.join('\n');
}

describe('every chapter of docs/FEATURES.md has a part of the help', () => {
  it('finds the chapters', () => {
    expect(chapters.length).toBeGreaterThan(10);
  });

  it('each is mapped to a part that exists, or says why not', () => {
    expect(
      chapters.filter((title) => !Object.hasOwn(CHAPTERS, title)),
      'map the new chapter to a part of the help in CHAPTERS, or say why none',
    ).toEqual([]);
    for (const [title, covered] of Object.entries(CHAPTERS)) {
      expect(chapters, `"${title}" is no chapter of FEATURES.md any more`).toContain(title);
      if (typeof covered === 'string') expect(HELP_PARTS, title).toContain(covered);
      else expect(covered.none.length, title).toBeGreaterThan(10);
    }
  });

  it('the help parts named are in the help dialog', () => {
    const dialog = readFileSync('src/entrypoints/tree/Help.svelte', 'utf8');
    for (const covered of Object.values(CHAPTERS)) {
      if (typeof covered === 'string') expect(dialog).toContain(`id="help-${covered}"`);
    }
  });
});

describe('what the help mentions', () => {
  const help = helpText();

  it('the gaps name sections that exist', () => {
    for (const { heading } of FEATURE_GAPS) expect(headings, heading).toContain(heading);
  });

  it('a gap the help has closed leaves the list', () => {
    const closed = FEATURE_GAPS.filter(({ mentioned }) => mentioned.test(help));
    expect(closed.map((gap) => gap.heading)).toEqual([]);
  });

  for (const { heading } of FEATURE_GAPS) it.todo(`the help covers "${heading}"`);

  it('what the help covers stays in it', () => {
    for (const { heading, mentioned } of FEATURES_COVERED) {
      expect(headings, heading).toContain(heading);
      expect(help, heading).toMatch(mentioned);
    }
  });
});
