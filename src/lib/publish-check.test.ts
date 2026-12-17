import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  allowedAuthor,
  commitFindings,
  DEFAULT_ALLOWED_AUTHORS,
  diffFindings,
  findingLine,
  findSecrets,
  findTerms,
  forbiddenPath,
  parseTerms,
  packageZipProblems,
  sourcesZipProblems,
  termsCheck,
  zipEntries,
  zipText,
  type PublishCommit,
  type PublishFinding,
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

  it('refuses local data, the server, the website and private planning, tracked or not', () => {
    for (const name of [
      'server/data/x.sqlite',
      'server/package.json',
      'website/package.json',
      'website/src/pages/en/index.astro',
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

describe('the folders WXT leaves out of the sources zip', () => {
  // WXT packs the folder, not what git has: a folder the check refuses but WXT packs would
  // only fail at `npm run zip`, at the release.
  it('are the server and the website, besides local files', () => {
    const config = readFileSync('wxt.config.ts', 'utf8');
    for (const folder of ['server', 'website', 'local', 'tickets', '.claude']) {
      expect(config, folder).toContain(`'${folder}/**'`);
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

  it('a licence that has to be in the notices is named when it is not', () => {
    const required = [{ name: 'Chromium', text: 'its terms\n' }];
    const names = ['LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES.txt'];
    expect(packageZipProblems(names, 'before\nits terms\nafter', required)).toEqual([]);
    expect(packageZipProblems(names, 'others', required)).toEqual([
      'THIRD-PARTY-LICENSES.txt: without the licence of Chromium',
    ]);
  });

  it.each([true, false])('reads a file in a zip (packed: %s)', (packed) => {
    const text = 'its terms '.repeat(20);
    const content = packed ? deflateRawSync(text) : Buffer.from(text);
    const name = Buffer.from('a.txt');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(packed ? 8 : 0, 10);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(local.length + name.length + content.length, 16);
    const zip = Buffer.concat([local, name, content, central, name, end]);
    expect(zipText(zip, 'a.txt')).toBe(text);
    expect(zipText(zip, 'b.txt')).toBeUndefined();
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
    expect(forbiddenPath('website/.env')).toBeDefined();
    expect(forbiddenPath('website/.env.example')).toBeUndefined();
    expect(forbiddenPath('website/dist/index.html')).toBeDefined();
    expect(forbiddenPath('website/.astro/types.d.ts')).toBeDefined();
    expect(forbiddenPath('website/src/pages/en/index.astro')).toBeUndefined();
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

describe('what the check reports', () => {
  const NOREPLY = '12345+someone@users.noreply.github.com';
  const commit = (over: Partial<PublishCommit> = {}): PublishCommit => ({
    hash: '0123456789abcdef',
    authorName: 'someone',
    author: NOREPLY,
    committerName: 'someone',
    committer: NOREPLY,
    message: 'A change\n\nWhy it was made.',
    ...over,
  });
  const lines = (findings: PublishFinding[]) => findings.map((finding) => findingLine(finding));

  it('without terms: an error, but skipped where no secrets can be', () => {
    expect(termsCheck(true, false)).toBe('check');
    expect(termsCheck(true, true)).toBe('check');
    expect(termsCheck(false, false)).toBe('missing');
    expect(termsCheck(false, true)).toBe('skip');
  });

  it('a term in a message: the commit and the line, not the term', () => {
    const found = commitFindings(
      commit({ message: 'A change\n\nTried on DESKTOP-ABC1 first.' }),
      ['desktop-abc1'],
      DEFAULT_ALLOWED_AUTHORS,
      false,
    );
    expect(lines(found)).toEqual(['term    0123456 message:3: a personal term matched']);
    expect(findingLine(found[0]!, true)).toContain('("desktop-abc1")');
    expect(commitFindings(commit(), ['desktop-abc1'], DEFAULT_ALLOWED_AUTHORS, false)).toEqual([]);
  });

  it('a term in the name or address of who made the commit, also behind a noreply address', () => {
    const found = commitFindings(
      commit({ authorName: 'Jane Example', committer: 'jane@mail.example' }),
      ['jane example', 'jane@mail.example'],
      [/./],
      false,
    );
    expect(lines(found)).toEqual([
      "term    0123456 author: a personal term matched in the author's name or address",
      "term    0123456 committer: a personal term matched in the committer's name or address",
    ]);
  });

  it('an address that is not a noreply address: an error, and never printed', () => {
    const found = commitFindings(
      commit({ author: 'someone@mail.example' }),
      [],
      DEFAULT_ALLOWED_AUTHORS,
      false,
    );
    expect(lines(found)).toEqual([
      'author  0123456 author: the address is not a GitHub noreply address',
    ]);
    expect(found[0]?.warning).toBeUndefined();
    expect(findingLine(found[0]!, true)).toContain('someone@mail.example');
  });

  it('a contributor may choose their address: a warning from outside and when merged on GitHub', () => {
    const outside = commitFindings(
      commit({ author: 'someone@mail.example', committer: 'someone@mail.example' }),
      [],
      DEFAULT_ALLOWED_AUTHORS,
      true,
    );
    expect(lines(outside)).toEqual([
      'warning 0123456 author: the address is not a GitHub noreply address',
      'warning 0123456 committer: the address is not a GitHub noreply address',
    ]);
    const merged = commitFindings(
      commit({ author: 'someone@mail.example', committer: 'noreply@github.com' }),
      [],
      DEFAULT_ALLOWED_AUTHORS,
      false,
    );
    expect(merged.map((finding) => finding.warning)).toEqual([true]);
    // A personal term stays an error there too.
    const own = commitFindings(
      commit({ author: 'jane@mail.example', committer: 'noreply@github.com' }),
      ['jane@mail.example'],
      DEFAULT_ALLOWED_AUTHORS,
      true,
    );
    expect(own.map((finding) => [finding.kind, finding.warning])).toEqual([
      ['term', undefined],
      ['author', true],
    ]);
  });

  it('a secret in a message', () => {
    const key = `TBK-${Array.from({ length: 13 }, () => 'AB12').join('-')}`;
    expect(
      lines(
        commitFindings(commit({ message: `Key\r\n${key}` }), [], DEFAULT_ALLOWED_AUTHORS, false),
      ),
    ).toEqual(['secret  0123456 message:2: Tab-Bat key']);
  });

  it('added lines: the file and the line in it, not the term', () => {
    const key = `TBK-${Array.from({ length: 13 }, () => 'AB12').join('-')}`;
    const diff = [
      'diff --git a/docs/a.md b/docs/a.md',
      'index 111..222 100644',
      '--- a/docs/a.md',
      '+++ b/docs/a.md',
      '@@ -3 +3,2 @@ a heading',
      '-removed, with Jane Example in it',
      '+fine',
      '+by Jane Example',
      '@@ -20,0 +22 @@',
      // An added line that looks like a file header is content.
      '+++ b/Jane Example',
      'diff --git a/src/b.ts b/src/b.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/b.ts',
      '@@ -0,0 +1,2 @@',
      `+const key = '${key}';`,
      '+// jane example, DESKTOP-ABC1',
      'diff --git a/gone.txt b/gone.txt',
      'deleted file mode 100644',
      '--- a/gone.txt',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-Jane Example',
    ].join('\n');
    const found = diffFindings('0123456789abcdef', diff, ['jane example', 'desktop-abc1']);
    expect([...new Set(lines(found))]).toEqual([
      'term    0123456 docs/a.md:4: a personal term matched',
      'term    0123456 docs/a.md:22: a personal term matched',
      'secret  0123456 src/b.ts:1: Tab-Bat key',
      'term    0123456 src/b.ts:2: a personal term matched',
    ]);
    expect(lines(found).join('\n')).not.toMatch(/jane|desktop/i);
    expect(found.filter((finding) => finding.where.endsWith('b.ts:2'))).toHaveLength(2);
  });
});

describe('the script, on a repository of its own', () => {
  const SCRIPT = join(import.meta.dirname, '../../scripts/check-publish.mjs');
  const TERM = 'Jane Example';

  /** A repository with one commit that adds a file with a personal term in it. */
  function repository(email: string): string {
    const folder = mkdtempSync(join(tmpdir(), 'tab-bat-publish-'));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=someone', '-c', `user.email=${email}`, ...args], {
        cwd: folder,
        encoding: 'utf8',
      });
    git('init', '--quiet');
    writeFileSync(join(folder, 'notes.md'), `# Notes\n\nwritten by ${TERM}\n`);
    git('add', 'notes.md');
    git('commit', '--quiet', '--no-gpg-sign', '-m', 'Notes');
    return folder;
  }

  function run(folder: string, env: Record<string, string>, args: string[] = []) {
    const clean = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !/^(TAB_BAT_|CI$|GITHUB_ACTIONS$)/.test(name)),
    );
    return spawnSync(process.execPath, [SCRIPT, '--range', 'HEAD', ...args], {
      cwd: folder,
      env: { ...clean, ...env },
      encoding: 'utf8',
    });
  }

  it('a hit names the file and the line, never the term, and in CI not even on request', () => {
    const folder = repository('12345+someone@users.noreply.github.com');
    const hit = run(folder, { TAB_BAT_PUBLISH_TERMS: TERM });
    expect(hit.status).toBe(1);
    expect(hit.stdout).toMatch(/term {4}[0-9a-f]{7} notes\.md:3: a personal term matched/);
    expect(hit.stdout + hit.stderr).not.toContain(TERM);

    const ci = run(folder, { TAB_BAT_PUBLISH_TERMS: TERM, CI: 'true' }, ['--show']);
    expect(ci.status).toBe(1);
    expect(ci.stdout + ci.stderr).not.toContain(TERM);

    const shown = run(folder, { TAB_BAT_PUBLISH_TERMS: TERM }, ['--show']);
    expect(shown.stdout).toContain(`("${TERM}")`);
  }, 60_000);

  it('without terms: an error, but a notice in a pull request that gets no secrets', () => {
    const folder = repository('someone@mail.example');
    const own = run(folder, {});
    expect(own.status).toBe(1);
    expect(own.stdout).toMatch(/setup: no personal terms/);
    expect(own.stdout).toMatch(/author {2}[0-9a-f]{7} author: the address is not/);
    expect(own.stdout).not.toContain('someone@mail.example');

    const outside = run(folder, {
      TAB_BAT_WITHOUT_SECRETS: 'true',
      CI: 'true',
      GITHUB_ACTIONS: 'true',
    });
    expect(outside.status, outside.stdout + outside.stderr).toBe(0);
    expect(outside.stdout).toMatch(/::notice::Personal terms were not checked/);
    expect(outside.stdout).toMatch(/::warning::warning [0-9a-f]{7} author: the address is not/);
    expect(outside.stdout).not.toContain('someone@mail.example');
  }, 60_000);
});
