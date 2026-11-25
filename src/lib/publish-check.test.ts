import { describe, expect, it } from 'vitest';
import {
  allowedAuthor,
  DEFAULT_ALLOWED_AUTHORS,
  findSecrets,
  findTerms,
  forbiddenPath,
  parseTerms,
  packageZipProblems,
  sourcesZipProblems,
  zipEntries,
} from './publish-check';

/** A zip as WXT writes one, stored without compression; folders end with a slash. */
function zipOf(names: string[]): Uint8Array {
  const encoder = new TextEncoder();
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const name of names) {
    const bytes = [...encoder.encode(name)];
    const offset = local.length;
    local.push(...u32(0x04034b50), ...new Array<number>(22).fill(0), ...u16(bytes.length));
    local.push(...u16(0), ...bytes);
    central.push(...u32(0x02014b50), ...new Array<number>(24).fill(0), ...u16(bytes.length));
    central.push(...u16(0), ...u16(0), ...new Array<number>(8).fill(0), ...u32(offset), ...bytes);
  }
  const end = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(names.length),
    ...u16(names.length),
    ...u32(central.length),
    ...u32(local.length),
    ...u16(0),
  ];
  return new Uint8Array([...local, ...central, ...end]);
}

describe('the sources zip for addons.mozilla.org', () => {
  const tracked = new Set(['package.json', 'src/lib/tree/tree.ts', 'server/package.json']);

  it('reads the names of the files in a zip, without folders', () => {
    expect(zipEntries(zipOf(['src/', 'src/lib/tree/tree.ts', 'package.json']))).toEqual([
      'src/lib/tree/tree.ts',
      'package.json',
    ]);
    expect(() => zipEntries(new Uint8Array(30))).toThrow('Not a zip file');
  });

  it('accepts only files git tracks', () => {
    expect(sourcesZipProblems(['package.json', 'src/lib/tree/tree.ts'], tracked)).toEqual([]);
    expect(sourcesZipProblems(['notes.txt'], tracked)).toEqual(['notes.txt: not in git']);
  });

  it('refuses local data, the server and private planning, tracked or not', () => {
    for (const name of [
      'server/data/x.sqlite',
      'server/package.json',
      'tab-bat.sqlite-wal',
      '.env',
      'server/.env',
      'tickets/0001.md',
      'local/samples/export.json',
      'CLAUDE.md',
      '.claude/settings.local.json',
    ]) {
      expect(sourcesZipProblems([name], tracked), name).toEqual([`${name}: never in the sources`]);
    }
  });
});

describe('the licence files in an extension package', () => {
  it('are all there, or each missing one is named', () => {
    expect(
      packageZipProblems(
        zipEntries(zipOf(['manifest.json', 'LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES.txt'])),
      ),
    ).toEqual([]);
    expect(packageZipProblems(['manifest.json', 'NOTICE', 'docs/LICENSE'])).toEqual([
      'LICENSE: missing',
      'THIRD-PARTY-LICENSES.txt: missing',
    ]);
  });
});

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

  it('a file in the root named like a piece of a command line', () => {
    expect(forbiddenPath('console.log(m.chromePath()))')).toBeDefined();
    expect(forbiddenPath('notes .txt')).toBeDefined();
    expect(forbiddenPath('a;b')).toBeDefined();
    expect(forbiddenPath('package.json')).toBeUndefined();
    expect(forbiddenPath('.prettierrc.json')).toBeUndefined();
    expect(forbiddenPath('src/lib/i18n/messages/de.ts')).toBeUndefined();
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
