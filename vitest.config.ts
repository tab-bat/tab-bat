import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';
import { COVERAGE_EXCLUDE } from './src/lib/coverage-check.ts';

/**
 * `vitest related <files>`: only the tests that import these files (the targeted checks). Read
 * from the command line, so that nothing left set in a shell turns the floors off elsewhere.
 */
const SOME_TESTS = process.argv[2] === 'related';

/** Component tests: `.svelte` files rendered into a page made by happy-dom (decision 0018). */
const COMPONENT_TESTS = 'src/**/*.component.test.ts';

export default defineConfig({
  // Svelte compiles the runes of `.svelte.ts` modules, so that `TreeClient` can be tested.
  plugins: [WxtVitest(), svelte({ configFile: false })],
  test: {
    // The machine and WXT's fake browser first: modules read the global `navigator` and
    // `browser` when they load.
    setupFiles: ['src/test/machine.ts', 'virtual:wxt-setup', 'src/test/setup.ts'],
    // Six times Vitest's default: a test that takes a second alone is not stopped when the
    // machine is busy (several runs at once, coverage on CI), and one that hangs still ends.
    // Tests that measure time or play long runs set their own (src/lib/test/large.ts).
    testTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'eslint-rules/**/*.test.js'],
          exclude: [COMPONENT_TESTS],
        },
      },
      {
        extends: true,
        // Svelte's browser code (not its server rendering), and the page emptied after each test.
        plugins: [svelteTesting()],
        test: {
          name: 'components',
          include: [COMPONENT_TESTS],
          environment: 'happy-dom',
          setupFiles: ['src/test/waiting.ts'],
        },
      },
    ],
    // `npm run coverage`. Per file, new and changed files are held to more by
    // scripts/check-coverage.mjs (CONTRIBUTING.md, "Tests").
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: COVERAGE_EXCLUDE,
      reporter: ['text-summary', 'json'],
      // Floors per folder, a little under the numbers of today; raise them when those rise.
      // Not for a run of only some tests: the folders' numbers then come from those tests alone.
      thresholds: SOME_TESTS
        ? {}
        : {
            'src/lib/{tree,lists,shared,storage,import}/**': { lines: 95, branches: 85 },
            'src/lib/sync/**': { lines: 92, branches: 85 },
            'src/lib/*.ts': { lines: 85, branches: 80 },
            'src/lib/background/**': { lines: 60, branches: 50 },
            'src/entrypoints/**/*.ts': { lines: 30, branches: 28 },
          },
    },
  },
});
