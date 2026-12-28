import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import autoImports from './.wxt/eslint-auto-imports.mjs';
import tabBat, { JSON_PARSE_CAST, SHARED_SET_VALUE } from './eslint-rules/index.js';

export default ts.config(
  {
    ignores: [
      '.output/',
      '.wxt/',
      'coverage/',
      // Worktrees of parallel work (git-ignored).
      '.claude/',
      '.browsers/',
      '.chrome-profile/',
      '.chrome-profile-real/',
      '.firefox-profile/',
      'local/',
      // The website (Astro) has its own checks: format and astro check (website/README.md).
      'website/',
      'node_modules/',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs.recommended,
  autoImports,
  {
    languageOptions: {
      globals: { ...globals.browser },
      // Named, so that a checkout inside another one (a git worktree under .claude/) does not
      // see two candidate folders and stop with "No tsconfigRootDir was set".
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['scripts/**', 'tests/**', '*.config.{js,ts}'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: { parser: ts.parser },
    },
  },
  // With the types: promises not forgotten, switches complete. Only these rules,
  // not all of recommendedTypeChecked: the rest finds nothing here that is a real fault.
  // And Tab-Bat's own: no silent catch, no `JSON.parse(...) as T`, no lookup of a name that may
  // be any text on a plain object, no shared state written back whole, no `currentTarget` read
  // after its event (CONTRIBUTING.md, rules 1, 4, 6).
  {
    files: ['src/**/*.ts', 'src/**/*.svelte'],
    ignores: ['**/*.test.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: ['.svelte'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { 'tab-bat': tabBat },
    rules: {
      'tab-bat/log-ids': 'error',
      'tab-bat/no-late-current-target': 'error',
      'tab-bat/no-silent-catch': 'error',
      'tab-bat/no-string-key-lookup': 'error',
      'no-restricted-syntax': ['error', JSON_PARSE_CAST, SHARED_SET_VALUE],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  // Every copy of the tree view goes through `TreeClient`, which remembers a copy out of a
  // private list so that its paste into a normal list asks (decision 0016).
  {
    files: ['src/entrypoints/tree/**/*.ts', 'src/entrypoints/tree/**/*.svelte'],
    ignores: ['**/*.test.ts', 'src/entrypoints/tree/tree-client.svelte.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        JSON_PARSE_CAST,
        SHARED_SET_VALUE,
        {
          selector:
            "MemberExpression[object.object.name='navigator'][object.property.name='clipboard'][property.name='writeText']",
          message:
            'Copy through TreeClient (copyTree, copyAddresses, copyAddress): it remembers a copy out of a private list.',
        },
      ],
    },
  },
);
