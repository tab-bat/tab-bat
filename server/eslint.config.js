import js from '@eslint/js';
import globals from 'globals';
import ts from 'typescript-eslint';
import tabBat, { JSON_PARSE_CAST } from '../eslint-rules/index.js';

export default ts.config(
  { ignores: ['node_modules/', 'data/'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  // Tab-Bat's own rules, as for the extension (CONTRIBUTING.md, rules 4, 6); the lookup rule
  // needs the types.
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { 'tab-bat': tabBat },
    rules: {
      'tab-bat/no-silent-catch': 'error',
      'tab-bat/no-string-key-lookup': 'error',
      'no-restricted-syntax': ['error', JSON_PARSE_CAST],
    },
  },
);
