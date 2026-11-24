import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';
import { COVERAGE_EXCLUDE } from './src/lib/coverage-check.ts';

export default defineConfig({
  // Svelte compiles the runes of `.svelte.ts` modules, so that `TreeClient` can be tested.
  plugins: [WxtVitest(), svelte({ configFile: false })],
  test: {
    include: ['src/**/*.test.ts', 'eslint-rules/**/*.test.js'],
    setupFiles: ['src/test/setup.ts'],
    // `npm run coverage`. Per file, new and changed files are held to more by
    // scripts/check-coverage.mjs (CONTRIBUTING.md, "Tests").
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: COVERAGE_EXCLUDE,
      reporter: ['text-summary', 'json'],
      // Floors per folder, a little under the numbers of today; raise them when those rise.
      thresholds: {
        'src/lib/{tree,lists,shared,storage,import}/**': { lines: 95, branches: 85 },
        'src/lib/sync/**': { lines: 92, branches: 85 },
        'src/lib/*.ts': { lines: 85, branches: 80 },
        'src/lib/background/**': { lines: 60, branches: 50 },
        'src/entrypoints/**/*.ts': { lines: 30, branches: 28 },
      },
    },
  },
});
