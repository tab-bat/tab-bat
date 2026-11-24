import { describe, expect, it } from 'vitest';
import {
  allowedAuthor,
  DEFAULT_ALLOWED_AUTHORS,
  findSecrets,
  findTerms,
  forbiddenPath,
  parseTerms,
} from './publish-check';

describe('what must not be pushed', () => {
  it('local, private and generated files', () => {
    expect(forbiddenPath('local/samples/export.json')).toBeDefined();
    expect(forbiddenPath('local/README.md')).toBeUndefined();
    expect(forbiddenPath('tickets/README.md')).toBeDefined();
    expect(forbiddenPath('server/.env')).toBeDefined();
    expect(forbiddenPath('server/.env.local')).toBeDefined();
    expect(forbiddenPath('server/.env.example')).toBeUndefined();
    expect(forbiddenPath('server/data/tab-bat.sqlite')).toBeDefined();
    expect(forbiddenPath('.chrome-profile-real/Default/x')).toBeDefined();
    expect(forbiddenPath('docs/tab-bat-diagnose-2026-11-22.json')).toBeDefined();
    expect(forbiddenPath('my-TabsOutliner-export.json')).toBeDefined();
    expect(forbiddenPath('src\\lib\\tree\\tree.ts')).toBeUndefined();
    expect(forbiddenPath('src/lib/import/tabs-outliner.ts')).toBeUndefined();
  });

  it('only the noreply addresses as authors', () => {
    expect(allowedAuthor('12345+someone@users.noreply.github.com', DEFAULT_ALLOWED_AUTHORS)).toBe(
      true,
    );
    expect(allowedAuthor('noreply@github.com', DEFAULT_ALLOWED_AUTHORS)).toBe(true);
    expect(allowedAuthor('someone@example.com', DEFAULT_ALLOWED_AUTHORS)).toBe(false);
  });

  it('personal terms as whole words, any case', () => {
    expect(findTerms('Written by Jane Example', ['jane example', 'Doe'])).toEqual(['jane example']);
    expect(findTerms('janet', ['jane'])).toEqual([]);
    expect(findTerms('see DESKTOP-ABC1 for details', ['desktop-abc1'])).toEqual(['desktop-abc1']);
    // Too short to search for without false alarms.
    expect(findTerms('an ab', ['ab'])).toEqual([]);
  });

  it('secrets: keys, codes, tokens; short examples in docs are fine', () => {
    const key = `TBK-${Array.from({ length: 13 }, () => 'AB12').join('-')}`;
    expect(findSecrets(`code: ${key}`)).toEqual(['Tab-Bat key']);
    expect(findSecrets('shown as `TBK-XXXX-…`')).toEqual([]);
    expect(findSecrets(`TBS1-${'a'.repeat(80)}`)).toEqual(['setup code']);
    // Put together here, so that this file itself holds nothing that looks like a secret.
    expect(findSecrets(['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '))).toEqual(['private key']);
    expect(findSecrets(['const token = "9f2c', '41aa07d3be5c"'].join(''))).toEqual([
      'password or token in a string',
    ]);
    // Made-up values in tests and examples.
    expect(findSecrets("const TOKEN = 'test-token-0123456789'")).toEqual([]);
    expect(findSecrets(`const token = "${'x'.repeat(20)}"`)).toEqual([]);
    expect(findSecrets('token: string')).toEqual([]);
  });

  it('terms from a file or a variable', () => {
    expect(parseTerms('Jane Example\n# a comment\n\nDESKTOP-ABC1, laptop-jane # mine')).toEqual([
      'Jane Example',
      'DESKTOP-ABC1',
      'laptop-jane',
    ]);
  });
});
