import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import {
  BROWSER_SMOKE,
  browserTestPlan,
  coversOf,
  needsServer,
  needsWebsite,
  readsFiles,
  removedTexts,
  runsAllUnitTests,
  unitTestPlan,
  type TestFile,
} from './changed-checks';

const there = () => true;

const tests: TestFile[] = [
  { path: 'src/lib/i18n/keys.test.ts', source: "import { t } from './index';" },
  { path: 'src/lib/help-links.test.ts', source: 'expect(t.help.title).toBe("Help");' },
  { path: 'src/lib/help-search.test.ts', source: 'search()' },
  { path: 'src/lib/tree/sort.test.ts', source: "import { t } from '../i18n'; t.tree.sort;" },
  {
    path: 'src/lib/context-menu.test.ts',
    source: "import menu from './i18n/messages/contextMenu';",
  },
  { path: 'src/lib/docs-links.test.ts', source: "readFileSync('docs/FEATURES.md')" },
  { path: 'src/lib/browser-tests.test.ts', source: "readdirSync('tests/browser')" },
  { path: 'src/lib/mutate-check.test.ts', source: "readFileSync('scripts/guards.json')" },
];

describe('unitTestPlan', () => {
  it('runs all tests when a shared helper, the setup, a configuration or the packages changed', () => {
    for (const shared of [
      'src/test/setup.ts',
      'src/lib/test/hostile.ts',
      'src/lib/tree/test-tree.ts',
      'vitest.config.ts',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'wxt.config.ts',
    ]) {
      const plan = unitTestPlan(['src/lib/a.ts', shared], tests, there);
      expect(plan.all, shared).toBe(true);
      expect(plan.why).toBe(`${shared} is shared by the tests`);
    }
    expect(runsAllUnitTests('src/lib/tree/sort-windows.ts')).toBe(false);
  });

  it('hands changed code and changed tests to Vitest, which follows the imports', () => {
    const plan = unitTestPlan(
      [
        'src/lib/tree/sort.ts',
        'src/entrypoints/tree/App.svelte',
        'src/lib/tree/sort.test.ts',
        'eslint-rules/no-x.js',
      ],
      tests,
      there,
    );
    expect(plan).toEqual({
      all: false,
      why: '',
      related: [
        'eslint-rules/no-x.js',
        'src/entrypoints/tree/App.svelte',
        'src/lib/tree/sort.test.ts',
        'src/lib/tree/sort.ts',
      ],
      tests: [],
    });
  });

  it('leaves out deleted code: no test imports it any more', () => {
    const plan = unitTestPlan(['src/lib/gone.ts'], tests, (path) => path !== 'src/lib/gone.ts');
    expect(plan.related).toEqual([]);
  });

  it('for changed texts, runs the tests of the texts and those that name the part, not every importer', () => {
    expect(unitTestPlan(['src/lib/i18n/messages/help.ts'], tests, there)).toEqual({
      all: false,
      why: '',
      related: [],
      tests: [
        'src/lib/help-links.test.ts',
        'src/lib/help-search.test.ts',
        'src/lib/i18n/keys.test.ts',
      ],
    });
    expect(unitTestPlan(['src/lib/i18n/messages/contextMenu.ts'], tests, there).tests).toEqual([
      'src/lib/context-menu.test.ts',
      'src/lib/i18n/keys.test.ts',
    ]);
  });

  it('the logic of the texts is code like any other', () => {
    expect(unitTestPlan(['src/lib/i18n/locale.ts'], tests, there).related).toEqual([
      'src/lib/i18n/locale.ts',
    ]);
  });

  it('for other files, runs the tests that name the file, its name or its folder', () => {
    expect(unitTestPlan(['docs/FEATURES.md'], tests, there).tests).toEqual([
      'src/lib/docs-links.test.ts',
    ]);
    expect(unitTestPlan(['tests/browser/undo.test.mjs'], tests, there).tests).toEqual([
      'src/lib/browser-tests.test.ts',
    ]);
    expect(unitTestPlan(['scripts/guards.json'], tests, there).tests).toEqual([
      'src/lib/mutate-check.test.ts',
    ]);
    expect(unitTestPlan(['README.md', '.editorconfig'], tests, there)).toEqual({
      all: false,
      why: '',
      related: [],
      tests: [],
    });
  });

  it('a folder of one level does not count: every test names src or scripts', () => {
    expect(unitTestPlan(['scripts/other.mjs'], tests, there).tests).toEqual([]);
  });

  it('for any change, runs the tests that read files: imports do not lead to them', () => {
    const scan: TestFile = {
      path: 'src/lib/export.test.ts',
      source: "import { readdirSync } from 'node:fs';\nreaddirSync('src/entrypoints')",
    };
    for (const changed of [
      ['src/entrypoints/tree/App.svelte'],
      ['docs/WRITING.md'],
      ['README.md'],
    ]) {
      expect(unitTestPlan(changed, [...tests, scan], there).tests, changed[0]).toContain(
        'src/lib/export.test.ts',
      );
    }
    expect(unitTestPlan([], [...tests, scan], there).tests).toEqual([]);
  });

  it('for changed texts, also runs the tests that hold a removed text', () => {
    const component: TestFile = {
      path: 'src/entrypoints/tree/Cleanup.component.test.ts',
      source: "getByRole('button', { name: 'Select none' })",
    };
    expect(
      unitTestPlan(['src/lib/i18n/messages/dialogs.ts'], [...tests, component], there, [
        'Select none',
      ]).tests,
    ).toContain('src/entrypoints/tree/Cleanup.component.test.ts');
  });
});

describe('readsFiles', () => {
  it('knows a test by its use of the file system or of git', () => {
    for (const source of [
      "import { readFileSync } from 'node:fs';",
      "import { readdir } from 'node:fs/promises';",
      "import { execFileSync } from 'node:child_process';",
      "import { readFileSync } from 'fs';",
      "const pages = import.meta.glob('./pages/*.svelte');",
    ]) {
      expect(readsFiles({ path: 'a.test.ts', source }), source).toBe(true);
    }
    expect(readsFiles({ path: 'a.test.ts', source: "import { t } from './i18n';" })).toBe(false);
  });

  it('the tests of the repository: each that reads files is known as one', () => {
    // A test that reads files in a way `readsFiles` misses would not run for the changes it
    // checks; then widen `readsFiles`.
    const files = execFileSync(
      'git',
      ['ls-files', '--', 'src/**/*.test.ts', 'eslint-rules/**/*.test.js'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean);
    expect(files.length).toBeGreaterThan(100);
    const missed = files.filter((path) => {
      const source = readFileSync(path, 'utf8');
      return (
        /\b(readFileSync|readdirSync|readFile|readdir|existsSync|statSync|execFileSync|execSync|spawnSync|globSync|ls-files)\b/.test(
          source,
        ) && !readsFiles({ path, source })
      );
    });
    expect(missed).toEqual([]);
    expect(
      files.filter((path) => readsFiles({ path, source: readFileSync(path, 'utf8') })),
    ).toEqual(
      expect.arrayContaining([
        'src/entrypoints/options/pages.test.ts',
        'src/lib/docs-links.test.ts',
        'src/lib/errors.test.ts',
        'src/lib/export.test.ts',
        'src/lib/source-characters.test.ts',
        'src/lib/tree/private-list.test.ts',
        'src/lib/ui/live-regions.test.ts',
      ]),
    );
  });
});

describe('removedTexts', () => {
  const diff = [
    'diff --git a/src/lib/i18n/messages/dialogs.ts b/src/lib/i18n/messages/dialogs.ts',
    '--- a/src/lib/i18n/messages/dialogs.ts',
    '+++ b/src/lib/i18n/messages/dialogs.ts',
    '@@ -3,3 +3,3 @@',
    "-    selectNone: 'Select none',",
    "-    none: 'Keine auswählen', ok: 'OK',",
    '-    count: (n: number) => `${n} tabs left in “${name}”`,',
    "-    quote: 'Don\\'t ask again',",
    "+    selectNone: 'Select nothing',",
    'diff --git a/src/lib/tree/sort.ts b/src/lib/tree/sort.ts',
    "-    const label = 'Not a text of the interface';",
  ].join('\n');

  it('takes the strings and the fixed parts of templates on removed lines of the texts', () => {
    expect(removedTexts(diff)).toEqual([
      "Don't ask again",
      'Keine auswählen',
      'Select none',
      'tabs left in “',
    ]);
  });

  it('nothing without a diff of the texts', () => {
    expect(removedTexts('')).toEqual([]);
  });
});

describe('needsServer and needsWebsite', () => {
  it('the server: its files, the changelog its version tests read, the shared hostile values', () => {
    expect(needsServer(['server/src/app.ts'])).toBe(true);
    expect(needsServer(['CHANGELOG.md'])).toBe(true);
    expect(needsServer(['src/lib/test/hostile.ts'])).toBe(true);
    expect(needsServer(['LICENSE'])).toBe(true);
    expect(needsServer(['NOTICE'])).toBe(true);
    expect(needsServer(['src/lib/tree/sort.ts', 'docs/FEATURES.md'])).toBe(false);
  });

  it('the server: every file outside its folder that its tests name', () => {
    // Its own package.json and lockfile have the same names as the repository's.
    const own = ['package.json', 'package-lock.json'];
    const tracked = (folder: string) =>
      execFileSync('git', ['ls-files', '--', folder], { encoding: 'utf8' })
        .split('\n')
        .filter(Boolean);
    const files = new Set(tracked('.'));
    const named = tracked('server/test')
      .flatMap((test) => [...readFileSync(test, 'utf8').matchAll(/'([^'\n]+)'/g)])
      .map((match) => (match[1] as string).replace(/^(\.\.\/)+/, ''))
      .filter((name) => files.has(name) && !own.includes(name));
    expect(named).toEqual(expect.arrayContaining(['CHANGELOG.md', 'LICENSE', 'NOTICE']));
    expect(named.filter((path) => !needsServer([path]))).toEqual([]);
  });

  it('the website: the texts it shows, as for its job in CI', () => {
    expect(needsWebsite(['docs/PRIVACY.md'])).toBe(true);
    expect(needsWebsite(['src/lib/i18n/messages/news.ts'])).toBe(true);
    expect(needsWebsite(['src/lib/tree/sort.ts'])).toBe(false);
  });
});

describe('browserTestPlan', () => {
  const files = [
    'tests/browser/events.test.mjs',
    'tests/browser/firefox-sort-windows.test.mjs',
    'tests/browser/firefox-sync.test.mjs',
    'tests/browser/firefox-tree-events.test.mjs',
    'tests/browser/firefox.test.mjs',
    'tests/browser/opening.test.mjs',
    'tests/browser/settings.test.mjs',
    'tests/browser/sort-windows.test.mjs',
    'tests/browser/sync.test.mjs',
    'tests/browser/tree-events.test.mjs',
    'tests/browser/undo.test.mjs',
  ];
  const sources = files.map((path) => ({
    path,
    source: path.endsWith('sort-windows.test.mjs') ? "await click('Sort windows ›');" : '',
  }));
  const picked = (changed: string[]) => [...browserTestPlan(changed, sources).files.keys()];

  it('runs none when nothing the extension is built from changed', () => {
    expect(
      picked([
        'docs/FEATURES.md',
        'server/src/app.ts',
        'src/lib/tree/sort.test.ts',
        'src/test/setup.ts',
      ]),
    ).toEqual([]);
  });

  it('runs all when a helper of the browser tests, their runner or the build changed', () => {
    for (const path of [
      'tests/browser/lib.mjs',
      'scripts/test-browser.mjs',
      'scripts/quiet-browser.mjs',
      'wxt.config.ts',
      'package-lock.json',
    ]) {
      const plan = browserTestPlan([path], sources);
      expect(plan.all, path).toBe(true);
      expect(plan.files.size).toBe(files.length);
    }
  });

  it('runs the smoke run for any change to the extension', () => {
    expect(picked(['src/lib/limits.ts'])).toEqual(BROWSER_SMOKE);
    expect(picked(['public/icon.png'])).toEqual(BROWSER_SMOKE);
  });

  it('adds changed browser tests and those named after a changed file, in both browsers', () => {
    const plan = browserTestPlan(
      ['src/lib/tree/sort-windows.ts', 'tests/browser/undo.test.mjs'],
      sources,
    );
    expect([...plan.files]).toEqual([
      ['tests/browser/firefox-sort-windows.test.mjs', 'named after src/lib/tree/sort-windows.ts'],
      ['tests/browser/firefox.test.mjs', 'smoke run'],
      ['tests/browser/sort-windows.test.mjs', 'named after src/lib/tree/sort-windows.ts'],
      ['tests/browser/tree-events.test.mjs', 'smoke run'],
      ['tests/browser/undo.test.mjs', 'changed'],
    ]);
  });

  it('matches names in kebab case, and a longer name that starts with the other', () => {
    expect(picked(['src/entrypoints/options/Settings.svelte'])).toContain(
      'tests/browser/settings.test.mjs',
    );
    expect(picked(['src/lib/background/browser-actions/opening-unloaded.ts'])).toContain(
      'tests/browser/opening.test.mjs',
    );
    expect(picked(['src/lib/undone.ts'])).not.toContain('tests/browser/undo.test.mjs');
  });

  describe('a test that says what it covers', () => {
    const covering = [
      ...sources.filter(({ path }) => !path.endsWith('/sync.test.mjs')),
      {
        path: 'tests/browser/sync.test.mjs',
        source: '// covers: src/lib/sync/, src/lib/shared/\n// covers: src/lib/messages.ts\n',
      },
    ];
    const pickedBy = (changed: string) => [...browserTestPlan([changed], covering).files];

    it('is picked by those files and folders, and the Firefox test that goes with it', () => {
      for (const changed of ['src/lib/shared/crdt.ts', 'src/lib/messages.ts']) {
        expect(pickedBy(changed)).toEqual([
          ['tests/browser/firefox-sync.test.mjs', `covers ${changed}`],
          ['tests/browser/firefox.test.mjs', 'smoke run'],
          ['tests/browser/sync.test.mjs', `covers ${changed}`],
          ['tests/browser/tree-events.test.mjs', 'smoke run'],
        ]);
      }
    });

    it('is not picked by its name any more', () => {
      expect(pickedBy('src/lib/tree/sync.ts').map(([file]) => file)).toEqual(BROWSER_SMOKE);
    });

    it('a Firefox test with a line of its own keeps to it', () => {
      const firefox = {
        path: 'tests/browser/firefox-sync.test.mjs',
        source: '// covers: src/lib/permissions.ts\n',
      };
      expect(coversOf(firefox, [...covering, firefox])).toEqual(['src/lib/permissions.ts']);
      expect(coversOf({ path: 'tests/browser/firefox-alone.test.mjs', source: '' }, [])).toEqual(
        [],
      );
    });
  });

  it('adds the tests that hold a removed text', () => {
    expect([
      ...browserTestPlan(['src/lib/i18n/messages/contextMenu.ts'], sources, ['Sort windows ›'])
        .files,
    ]).toContainEqual([
      'tests/browser/sort-windows.test.mjs',
      'holds the changed text "Sort windows ›"',
    ]);
  });

  describe('the browser tests of the repository', () => {
    const real: TestFile[] = readdirSync('tests/browser')
      .filter((file) => file.endsWith('.test.mjs'))
      .map((file) => `tests/browser/${file}`)
      .map((path) => ({ path, source: readFileSync(path, 'utf8') }));
    const tracked = execFileSync('git', ['ls-files', '--', 'src', 'public', 'assets'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
    /** What a change to one file of the extension runs, per file (but the runner's own rules, which run all). */
    const plans = tracked
      .map((path) => ({ path, plan: browserTestPlan([path], real) }))
      .filter(({ plan }) => !plan.all && plan.files.size > 0)
      .map(({ path, plan }) => ({ path, files: [...plan.files.keys()] }));

    it('the smoke run names tests that exist', () => {
      for (const file of BROWSER_SMOKE) expect(real.map(({ path }) => path)).toContain(file);
    });

    it('each is picked by a file of the extension', () => {
      // A test picked by none would only run in the full checks: say what it is about in its
      // head, `// covers: src/lib/…` (see `coversOf`).
      const picked = new Set(plans.flatMap(({ files }) => files));
      expect(real.map(({ path }) => path).filter((path) => !picked.has(path))).toEqual([]);
    });

    it('what they say they cover exists and is built into the extension', () => {
      const wrong = real.flatMap((test) =>
        coversOf(test, real)
          .filter(
            (path) =>
              !plans.some((plan) =>
                path.endsWith('/') ? plan.path.startsWith(path) : plan.path === path,
              ),
          )
          .map((path) => `${test.path}: ${path}`),
      );
      expect(wrong).toEqual([]);
    });

    it('a change to one file runs a small part of them', () => {
      // About 6 s each with several at once: more than this would cost minutes for every
      // change. Then name narrower files, or leave the test to the full checks.
      const many = plans.filter(({ files }) => files.length > real.length / 5);
      expect(many.map(({ path, files }) => `${path}: ${files.length}`)).toEqual([]);
    });

    it('a fix that came with a browser test runs it when the fixed file changes again', () => {
      const runs = (path: string) =>
        plans.find((plan) => plan.path === path)?.files.map((file) => topic(file));
      const topic = (file: string) => file.slice('tests/browser/'.length, -'.test.mjs'.length);
      expect(runs('src/lib/background/unpin.ts')).toEqual(
        expect.arrayContaining(['events', 'pinned-close', 'firefox-pinned-close']),
      );
      expect(runs('src/lib/background/link-menu.ts')).toEqual(
        expect.arrayContaining(['link-menu', 'page-menu', 'firefox-menus']),
      );
      expect(runs('src/lib/background/time-limit.ts')).toContain('opening');
      expect(runs('src/lib/tree/overview.ts')).toContain('tree-head');
      expect(runs('src/lib/tree/closing.ts')).toContain('new-tab-closing');
      expect(runs('src/lib/tree/sync.ts')).toEqual(
        expect.arrayContaining(['events', 'open-window', 'restart', 'firefox-menus']),
      );
      // Two devices against a storage location: not what `tree/sync.ts` is about.
      expect(runs('src/lib/tree/sync.ts')).not.toContain('sync');
      expect(runs('src/lib/shared/crdt.ts')).toEqual(
        expect.arrayContaining(['sync', 'firefox-sync']),
      );
    });
  });
});
