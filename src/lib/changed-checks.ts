import { sharedByTests, TEST_CONFIGURATION } from './mutate-check.ts';
import { isWebsiteInput } from './website-texts.ts';

/**
 * The targeted checks (`npm run check:changed`, docs/RELEASING.md step 1): what a change since
 * a ref needs of the unit tests, the server's and the website's checks and the browser tests.
 * The full checks (`npm run check:release`) run everything; these pick what a change can
 * have broken, so that a change is checked in minutes. Pure rules; `scripts/check-release.mjs`
 * gathers the changed files with git and runs the commands. Paths are relative to the
 * repository, with `/`.
 */

/** A test file and its text. */
export interface TestFile {
  path: string;
  source: string;
}

/**
 * Files every unit test depends on: the test setup and shared helpers, Vitest's
 * configuration, the packages, and the configurations of TypeScript and WXT (Vitest builds
 * with them). A change to one runs all unit tests.
 */
export function runsAllUnitTests(path: string): boolean {
  return sharedByTests(path) || TEST_CONFIGURATION.includes(path);
}

/**
 * Whether a test reads files (the source tree, the documentation, configuration) instead of
 * only importing them: a test of the files themselves, such as "no view makes a backup of its
 * own". Vitest's imports do not lead to it, so it runs for every change; together these take
 * seconds. `changed-checks.test.ts` fails when a test reads files in a way this misses.
 */
export function readsFiles(test: TestFile): boolean {
  return /\bnode:(fs|child_process)\b|from '(fs|child_process)'|import\.meta\.glob/.test(
    test.source,
  );
}

/**
 * The texts on the removed lines of the texts' diff (`git diff --unified=0` of
 * `src/lib/i18n/messages/`), in every language: the quoted strings, and the fixed parts of a
 * template. A test that checks a text by its words (a button's name) must see the change.
 * Pieces shorter than four characters or without a letter say too little to search for.
 */
export function removedTexts(diff: string): string[] {
  const found = new Set<string>();
  let inTexts = false;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('diff --git '))
      inTexts = /^diff --git a\/src\/lib\/i18n\/messages\//.test(line);
    if (!inTexts || !line.startsWith('-') || line.startsWith('---')) continue;
    const text = line.slice(1);
    for (const match of text.matchAll(
      /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g,
    )) {
      const literal = match[1] ?? match[2] ?? match[3] ?? '';
      for (const piece of literal.split(/\$\{[^}]*\}/)) {
        const plain = piece.replace(/\\(.)/g, '$1').trim();
        if (plain.length >= 4 && /\p{L}/u.test(plain)) found.add(plain);
      }
    }
  }
  return [...found].sort();
}

/** A file of code that tests import: Vitest follows the imports to the tests that use it. */
const IMPORTED = /^(src|eslint-rules)\/.+\.(ts|js|mjs|svelte|json)$/;

/** The texts of one part of the interface: `src/lib/i18n/messages/<part>.ts`. */
const TEXTS = /^src\/lib\/i18n\/messages\/([A-Za-z]+)\.ts$/;

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** What the unit tests run for a change. */
export interface UnitTestPlan {
  /** All of them; `why` names the file. */
  all: boolean;
  why: string;
  /** Changed files of code (and changed tests): Vitest runs the tests that import them. */
  related: string[];
  /** Test files picked by name: those that read files, check changed texts or name a changed file. */
  tests: string[];
}

/**
 * The unit tests a change needs.
 *
 * - A shared test helper, the setup, the configuration or the packages: all of them.
 * - Code (`src/`, `eslint-rules/`): the tests that import it, which Vitest finds
 *   (`vitest related`); a changed test runs itself.
 * - Texts (`src/lib/i18n/messages/<part>.ts`): almost every module imports the texts, so
 *   following the imports would run every test. Instead the tests of `src/lib/i18n/`, those
 *   that name the part (`t.<part>`, `messages/<part>`) and those named after it.
 *   Also every test that holds one of the removed texts (`removedTexts`).
 * - Any other file (documentation, scripts, workflows, data): the tests that name it, its
 *   name, or its folder (two levels or more, such as `tests/browser`): they read it.
 * - For any change, the tests that read files (`readsFiles`): they may read any file.
 *
 * `exists` says whether a file is still there: a deleted file has no tests that import it,
 * only those that named it, which changed with it.
 */
export function unitTestPlan(
  changed: readonly string[],
  tests: readonly TestFile[],
  exists: (path: string) => boolean,
  texts: readonly string[] = [],
): UnitTestPlan {
  const shared = changed.find(runsAllUnitTests);
  if (shared !== undefined) {
    return { all: true, why: `${shared} is shared by the tests`, related: [], tests: [] };
  }
  const related: string[] = [];
  const picked = new Set<string>();
  if (changed.length > 0) for (const test of tests) if (readsFiles(test)) picked.add(test.path);
  for (const test of tests)
    if (texts.some((text) => test.source.includes(text))) picked.add(test.path);
  for (const path of changed) {
    const texts = TEXTS.exec(path);
    if (texts) {
      const part = texts[1] as string;
      const names = new RegExp(`\\bt\\.${part}\\b|messages/${part}\\b`);
      for (const test of tests) {
        if (
          test.path.startsWith('src/lib/i18n/') ||
          baseName(test.path).startsWith(`${kebab(part)}`) ||
          names.test(test.source)
        )
          picked.add(test.path);
      }
    } else if (IMPORTED.test(path)) {
      if (exists(path)) related.push(path);
    } else {
      const name = baseName(path);
      const folder = path.slice(0, path.lastIndexOf('/'));
      const named = (source: string) =>
        source.includes(path) ||
        source.includes(name) ||
        (folder.includes('/') && source.includes(folder));
      for (const test of tests) if (named(test.source)) picked.add(test.path);
    }
  }
  return { all: false, why: '', related: related.sort(), tests: [...picked].sort() };
}

/**
 * Whether the server's type check and tests run: its files, what its tests read outside its
 * folder (the changelog for its version, the licence files it has copies of), or the shared
 * hostile values they import. `changed-checks.test.ts` reads the server's tests for others.
 */
export function needsServer(changed: readonly string[]): boolean {
  return changed.some(
    (path) =>
      path.startsWith('server/') ||
      ['CHANGELOG.md', 'LICENSE', 'NOTICE'].includes(path) ||
      path.startsWith('src/lib/test/'),
  );
}

/** Whether the website's checks run: the same files as for its job in CI. */
export function needsWebsite(changed: readonly string[]): boolean {
  return changed.some(isWebsiteInput);
}

/** Files the extension is built from: a change to one can change what the browser tests see. */
function buildsExtension(path: string): boolean {
  return (
    (path.startsWith('src/') && !/\.test\.ts$/.test(path) && !/^src\/(lib\/)?test\//.test(path)) ||
    path.startsWith('public/') ||
    path.startsWith('assets/') ||
    ['wxt.config.ts', 'tsconfig.json', 'package.json', 'package-lock.json'].includes(path)
  );
}

/**
 * Files every browser test depends on: their helpers, the script that runs them, the
 * configuration of the build and the packages.
 */
function runsAllBrowserTests(path: string): boolean {
  return (
    (path.startsWith('tests/browser/') && !path.endsWith('.test.mjs')) ||
    [
      'scripts/test-browser.mjs',
      'scripts/quiet-browser.mjs',
      'src/lib/browser-tests.ts',
      'wxt.config.ts',
      'package.json',
      'package-lock.json',
    ].includes(path)
  );
}

/** A small run of the most used paths in both browsers, for any change to the extension. */
export const BROWSER_SMOKE = [
  'tests/browser/firefox.test.mjs',
  'tests/browser/tree-events.test.mjs',
];

/**
 * What a browser test says it is about: its lines `// covers: <path>, <path>`, files or
 * folders (ending in `/`) the extension is built from. A Firefox test without such a line
 * (`firefox-pinned-close`) takes that of the Chrome test it goes with (`pinned-close`).
 */
export function coversOf(test: TestFile, tests: readonly TestFile[]): string[] {
  const said = [...test.source.matchAll(/^\/\/ covers: (.+)$/gm)].flatMap((line) =>
    (line[1] as string).split(',').map((path) => path.trim()),
  );
  if (said.length > 0 || !baseName(test.path).startsWith('firefox-')) return said;
  const path = test.path.replace('/firefox-', '/');
  const chrome = tests.find((other) => other.path === path);
  return chrome ? coversOf(chrome, tests) : [];
}

/** A file's topic: its name without folder and endings, in kebab case (`ContextMenu` → `context-menu`). */
function topicOf(path: string): string {
  const name = baseName(path).replace(
    /(\.component)?(\.test)?(\.svelte)?\.(ts|mjs|js|svelte)$/,
    '',
  );
  return kebab(name).replace(/^-/, '');
}

/** What the browser tests run for a change: the files, each with why. */
export interface BrowserTestPlan {
  all: boolean;
  /** Each picked file with the reason. */
  files: Map<string, string>;
}

/**
 * The browser tests a change needs, among `files` (the `tests/browser/*.test.mjs` with their
 * text).
 *
 * - Nothing the extension is built from and no browser test changed: none.
 * - A helper of the browser tests, the script that runs them, the build's configuration or
 *   the packages: all.
 * - Otherwise a smoke run in Chrome and Firefox (`BROWSER_SMOKE`), each changed browser test,
 *   the tests that say they cover a changed file or its folder (`coversOf`), and the tests
 *   that hold one of the removed texts (`removedTexts`).
 * - A test that says nothing is picked by its name (`sort-windows.ts` →
 *   `sort-windows.test.mjs` and `firefox-sort-windows.test.mjs`; a name that starts with the
 *   other's and a hyphen counts too). One that says what it covers is not: names of one word
 *   meet by accident (`tree/sync.ts`, the tree against the browser, and `sync.test.mjs`, two
 *   devices).
 *
 * `changed-checks.test.ts` fails when no file of the extension picks a browser test, and
 * when one file picks too many.
 *
 * Imports are not followed: the browser tests use the built extension. The full checks run
 * every file.
 */
export function browserTestPlan(
  changed: readonly string[],
  tests: readonly TestFile[],
  texts: readonly string[] = [],
): BrowserTestPlan {
  const files = tests.map((test) => test.path);
  const picked = new Map<string, string>();
  const all = changed.find(runsAllBrowserTests);
  if (all !== undefined) {
    for (const file of files) picked.set(file, `${all} changed`);
    return { all: true, files: picked };
  }
  const relevant = changed.filter(
    (path) => buildsExtension(path) || (path.startsWith('tests/browser/') && files.includes(path)),
  );
  if (relevant.length === 0) return { all: false, files: picked };
  const pick = (file: string, why: string) => {
    if (files.includes(file) && !picked.has(file)) picked.set(file, why);
  };
  for (const path of relevant) if (path.startsWith('tests/browser/')) pick(path, 'changed');
  for (const path of relevant) {
    if (path.startsWith('tests/browser/')) continue;
    const topic = topicOf(path);
    for (const test of tests) {
      const covers = coversOf(test, tests);
      if (covers.length > 0) {
        if (covers.some((c) => (c.endsWith('/') ? path.startsWith(c) : path === c)))
          pick(test.path, `covers ${path}`);
        continue;
      }
      const name = topicOf(test.path).replace(/^firefox-/, '');
      if (
        topic !== '' &&
        (name === topic || topic.startsWith(`${name}-`) || name.startsWith(`${topic}-`))
      )
        pick(test.path, `named after ${path}`);
    }
  }
  for (const test of tests) {
    const text = texts.find((t) => test.source.includes(t));
    if (text !== undefined) pick(test.path, `holds the changed text "${text}"`);
  }
  for (const file of BROWSER_SMOKE) pick(file, 'smoke run');
  return { all: false, files: new Map([...picked].sort(([a], [b]) => (a < b ? -1 : 1))) };
}
