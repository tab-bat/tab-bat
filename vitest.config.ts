import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  // Svelte compiles the runes of `.svelte.ts` modules, so that `TreeClient` can be tested.
  plugins: [WxtVitest(), svelte({ configFile: false })],
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
});
