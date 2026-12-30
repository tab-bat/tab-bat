import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELP_FOR_SECTION, HELP_PARTS, type HelpPart } from '../help-links';
import { t } from './index';

/**
 * Help and documentation stay in step (CONTRIBUTING.md, checklist 12): every section of the
 * settings either links to the help or says why it does not, every chapter of
 * docs/FEATURES.md names the part of the help that covers it, and every section (`###`) of it
 * names that part with the words that show it there, or says why the help leaves it out. A
 * new section or chapter is unknown here, so this test fails until someone decides.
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
  // The hidden developer menu (decision 0021): for contributors, described in FEATURES.md.
  'dev-news': 'the hidden developer menu, not in the help',
  'dev-setup': 'the hidden developer menu, not in the help',
  'dev-sync': 'the hidden developer menu, not in the help',
  'dev-backups': 'the hidden developer menu, not in the help',
  'dev-inside': 'the hidden developer menu, not in the help',
  'dev-big-tree': 'the hidden developer menu, not in the help',
  'dev-labs': 'the hidden developer menu, not in the help',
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

/** A section of FEATURES.md covered by a part of the help: the words that show it there. */
interface Covered {
  part: HelpPart;
  mentioned: RegExp;
}

/**
 * Every section (`###`) of FEATURES.md: the part of the help that covers it, with the words
 * that show it in that part (not anywhere in the help), or why the help leaves it out. A new
 * section is unknown here, so this test fails until someone decides.
 */
const SECTIONS: Record<string, Covered | { none: string }> = {
  // 2. The tree and its states
  'Windows and tabs': { part: 'states', mentioned: /Open windows have a light colored/ },
  'Nested tabs': { part: 'controls', mentioned: /becomes its child tab/ },
  'Tab groups': { part: 'groups', mentioned: /tab groups appear in the tree/ },
  Notes: { part: 'notes', mentioned: /record why something is open/ },
  'Separators and sections': { part: 'notes', mentioned: /starts a section/ },
  'Open, saved and archive': { part: 'states', mentioned: /go to the archive/ },
  'Closing, keeping and deleting': { part: 'controls', mentioned: /the entry stays saved/ },
  'Named, favorite and one-by-one windows': {
    part: 'controls',
    mentioned: /Named windows stay in the list[\s\S]*Open tabs one by one only/,
  },
  'Several lists in the tree': { part: 'lists', mentioned: /Active lists show in the tree/ },
  // 3. Working with the tree
  'Click modes': { part: 'controls', mentioned: /Click selects an entry/ },
  Selection: { part: 'controls', mentioned: /\+click selects a range/ },
  'Context menu': { part: 'controls', mentioned: /context menu with all actions/ },
  'Drag and drop': { part: 'controls', mentioned: /reorder tabs and windows/ },
  'Moving without dragging': { part: 'controls', mentioned: /Move without dragging/ },
  'Moving windows to another list': { part: 'lists', mentioned: /Move all windows to ›/ },
  'Sorting windows': { part: 'lists', mentioned: /Sort windows ›/ },
  'Copy and paste': { part: 'copy', mentioned: /copies the selected entries as Markdown/ },
  'Dropping links from outside': { part: 'controls', mentioned: /Links from a web page/ },
  "Add link to (the browser's right-click menu)": {
    part: 'controls',
    mentioned: /Tab-Bat: Add link to ›/,
  },
  'Already in the target window': { part: 'controls', mentioned: /already in the window/ },
  'This tab (in the quick list popup)': { part: 'quick-list', mentioned: /This tab ›/ },
  'Pinned tabs and sound': { part: 'controls', mentioned: /Pinned and sound/ },
  'Unloaded tabs': { part: 'controls', mentioned: /Unloaded tabs/ },
  'Missing titles': { part: 'controls', mentioned: /Missing titles/ },
  'Side by side (Chrome only)': { part: 'controls', mentioned: /split view/ },
  'Containers (Firefox only)': {
    part: 'controls',
    mentioned: /marks a tab that is in a Firefox container/,
  },
  'Undo and redo': { part: 'safety', mentioned: /takes back almost every change/ },
  'Collapse and expand': { part: 'controls', mentioned: /folds or unfolds all/ },
  Keyboard: { part: 'shortcuts', mentioned: /Toggle selection/ },
  // 4. Opening and closing
  'Opening saved entries': { part: 'states', mentioned: /reopens it in its place/ },
  'Partly open windows': { part: 'controls', mentioned: /only some of its tabs open/ },
  'Opening the tabs open last': { part: 'controls', mentioned: /Open the tabs open last/ },
  'Tab by tab': { part: 'tab-by-tab', mentioned: /Tab by tab ›/ },
  'Many tabs at once': { part: 'controls', mentioned: /more tabs than set in the settings/ },
  'At browser start': {
    part: 'controls',
    mentioned: /marked “Open at start”[\s\S]*empty start window/,
  },
  'Closing everything': { part: 'controls', mentioned: /Close all windows and keep them/ },
  'Placeholder page': { part: 'controls', mentioned: /a placeholder page says why/ },
  // 5. Finding things
  Search: { part: 'search', mentioned: /goes to the search/ },
  'Search in your own words': { part: 'search', mentioned: /own words/i },
  'Search the text of pages': { part: 'search', mentioned: /search the text of pages/i },
  'From the address bar': { part: 'search', mentioned: /From the address bar/ },
  'Quick list': { part: 'quick-list', mentioned: /quick list at the toolbar icon/i },
  'Jumping around': { part: 'controls', mentioned: /Follow the active tab/ },
  // 6. Lists and devices
  Lists: { part: 'lists', mentioned: /several lists of windows/ },
  'List status': { part: 'lists', mentioned: /its status/ },
  'More per list': { part: 'lists', mentioned: /“More …” with rename/ },
  'Deleting a list safely': { part: 'lists', mentioned: /Deleting a list deletes it/ },
  Devices: { part: 'lists', mentioned: /counts as a device/ },
  // 7. Private windows and private lists
  'Private windows': { part: 'private', mentioned: /Private windows show under their own head/ },
  'Private lists': { part: 'lists', mentioned: /A private list has a key of its own/ },
  'Moving between private and normal': {
    part: 'lists',
    mentioned: /Moving or copying entries out of a private list/,
  },
  // 8. Storage locations and sync
  'Storage locations': { part: 'lists', mentioned: /A storage location \(WebDAV/ },
  'The key': { part: 'lists', mentioned: /a key only your devices have/ },
  Status: { part: 'lists', mentioned: /when it last synced/ },
  'What syncs and what not': { part: 'lists', mentioned: /Settings can go along too/ },
  // 9. Backups, import and export
  'Automatic backups': { part: 'safety', mentioned: /Automatic backups in this browser/ },
  'Backup into the download folder': {
    part: 'safety',
    mentioned: /backup into the download folder/i,
  },
  'Export and import': { part: 'safety', mentioned: /Tabs Outliner exports/ },
  Bookmarks: { part: 'safety', mentioned: /Export as bookmarks/ },
  'Settings file and setup code': {
    none: 'only in the settings ("take-along", "also-sync"), whose introductions explain the steps',
  },
  'Start over': {
    none: 'a button in the settings with its own confirmation, which says what it does',
  },
  'Moving to the store version (Chrome)': {
    none: 'done once, for a development build; the steps are kept in the README only',
  },
  // 10. Clean-up
  'Old tabs': { part: 'states', mentioned: /saved tabs you have not used for a long time/ },
  'Duplicate tabs': { part: 'states', mentioned: /Duplicate tabs/ },
  // 11. Appearance and windows
  'Themes and colors': { none: 'in the settings, where each option shows what it changes' },
  'Animations and language': { none: 'in the settings, where each option shows what it changes' },
  'The tree window': {
    none: 'opening it, autostart and the setup: in the settings and the setup, whose hints say what they do',
  },
  'Side panel': { part: 'controls', mentioned: /Side panel/ },
  'Docking (Chrome only)': { part: 'controls', mentioned: /Docking/ },
  'The settings page': { none: 'the page itself; the help links to it with its "Settings" button' },
  Help: { none: 'the help itself' },
  'What is new': { part: 'controls', mentioned: /says once what is new/ },
  Labs: { part: 'labs', mentioned: /experiments/ },
  'Developer menu (for contributors)': {
    none: 'hidden on purpose (decision 0021): for testing, described here for contributors',
  },
  // 12. Privacy and permissions
  'What is stored where': { part: 'safety', mentioned: /Stored in this browser/ },
  Permissions: { part: 'safety', mentioned: /asked for only in the click that needs it/ },
  'Diagnostic log': { part: 'bugs', mentioned: /Save diagnostic log/ },
};

/**
 * Sections of FEATURES.md the help does not mention yet: the part that should, and the words
 * that would show it there. A ratchet: once the help has them, the test says to move the entry
 * to `SECTIONS`.
 */
const FEATURE_GAPS: Record<string, Covered> = {};

/** The text of a message: strings, pieces and lists as they are, functions with each choice. */
function textOf(value: unknown): string {
  const parts: string[] = [];
  const visit = (item: unknown): void => {
    if (typeof item === 'string') parts.push(item);
    // A list of pieces is one text: `Ctrl` and `+click` read as "Ctrl+click".
    else if (Array.isArray(item)) parts.push(item.map(textOf).join(''));
    // The help's functions take the click word or a choice of the browser or the click mode.
    else if (typeof item === 'function') [true, false].forEach((choice) => visit(item(choice)));
    else if (typeof item === 'object' && item !== null) Object.values(item).forEach(visit);
  };
  visit(value);
  return parts.join('\n');
}

/**
 * The English text of each part of the help dialog: the `t.help` texts that come after the
 * part's `id="help-…"` heading in Help.svelte, up to the next one. The keyboard shortcuts are
 * a component of their own, with the texts in `t.shortcuts`.
 */
function partTexts(): Map<string, string> {
  const dialog = readFileSync('src/entrypoints/tree/Help.svelte', 'utf8');
  // The dialog's own title has an id of the same form, but is no part.
  const starts = [...dialog.matchAll(/id="help-([\w-]+)"/g)].filter(([, id]) =>
    (HELP_PARTS as readonly string[]).includes(id!),
  );
  const texts = new Map<string, string>();
  starts.forEach((start, index) => {
    const end = starts[index + 1]?.index ?? dialog.length;
    // The formatter may break `t.help.name` before the dot.
    const keys = [...dialog.slice(start.index, end).matchAll(/t\.help\s*\.(\w+)/g)].map(
      ([, key]) => key!,
    );
    const help = t.help as Record<string, unknown>;
    texts.set(start[1]!, keys.map((key) => textOf(help[key])).join('\n'));
  });
  texts.set('shortcuts', `${texts.get('shortcuts') ?? ''}\n${textOf(t.shortcuts)}`);
  return texts;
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

describe('every section of docs/FEATURES.md is decided', () => {
  const parts = partTexts();

  it('finds the sections and the parts of the help', () => {
    expect(headings.length).toBeGreaterThan(50);
    expect(new Set(headings).size, 'two sections of the same name').toBe(headings.length);
    expect([...parts.keys()].sort()).toEqual([...HELP_PARTS].sort());
  });

  it('each is covered by a part of the help, says why not, or is a known gap', () => {
    expect(
      headings.filter(
        (heading) => !Object.hasOwn(SECTIONS, heading) && !Object.hasOwn(FEATURE_GAPS, heading),
      ),
      'add the new section to SECTIONS: the part of the help and its words, or why none',
    ).toEqual([]);
  });

  it('the lists name only sections that exist, each once', () => {
    const known = [...Object.keys(SECTIONS), ...Object.keys(FEATURE_GAPS)];
    expect(known.filter((heading) => !headings.includes(heading))).toEqual([]);
    expect(new Set(known).size).toBe(known.length);
  });

  it('the part named for a section says it', () => {
    for (const [heading, covered] of Object.entries(SECTIONS)) {
      if ('none' in covered) expect(covered.none.length, heading).toBeGreaterThan(10);
      else expect(parts.get(covered.part), heading).toMatch(covered.mentioned);
    }
  });

  it('a gap the help has closed leaves the list', () => {
    const closed = Object.entries(FEATURE_GAPS).filter(([, { part, mentioned }]) =>
      mentioned.test(parts.get(part) ?? ''),
    );
    expect(closed.map(([heading]) => heading)).toEqual([]);
  });

  for (const heading of Object.keys(FEATURE_GAPS)) it.todo(`the help covers "${heading}"`);
});
