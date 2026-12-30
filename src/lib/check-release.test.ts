import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * What `scripts/check-release.mjs` makes of the rules in `changed-checks.ts`, in a small
 * repository of its own: with `--plan` it says what it would run and runs nothing.
 */
describe('scripts/check-release.mjs --changed', () => {
  const script = resolve('scripts/check-release.mjs');
  let repo: string;
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-C', repo, ...args],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  const check = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [script, '--changed', '--plan', ...args],
      { cwd: repo, encoding: 'utf8' },
    );
    return { status, output: stdout + stderr };
  };

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'tab-bat-check-'));
    git('init', '-q', '-b', 'main');
    write('src/lib/a.ts', 'export const a = 1;\n');
    write('src/lib/a.test.ts', "import { a } from './a';\n");
    write('src/lib/low.ts', 'export const low = 1;\n');
    write('coverage-baseline.json', '{ "src/lib/low.ts": { "lines": 10, "branches": 10 } }');
    write('tests/browser/firefox.test.mjs', '// smoke\n');
    write('tests/browser/other.test.mjs', '// covers: src/lib/b.ts\n');
    write('website/package.json', '{}\n');
    commit('start');
    git('switch', '-q', '-c', 'issue');
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));

  it('stops when nothing changed: the ref is most likely wrong', () => {
    const { status, output } = check('--since', 'HEAD');
    expect(output).toContain('NOTHING CHANGED since HEAD');
    expect(status).toBe(1);
    expect(check('--since', 'HEAD', '--allow-empty').status).toBe(0);
    // Starts the script twice: 2 seconds alone, once 44 on a busy machine.
  }, 120_000);

  it('asks for a ref, and takes only a ref', () => {
    expect(check().output).toContain('--changed needs --since <ref>');
    expect(check('--since', 'main; echo').output).toContain('is not a ref');
  });

  it('measures the changed files and the baseline, apart from the report of a full run', () => {
    write('src/lib/a.ts', 'export const a = 2;\n');
    const { status, output } = check('--since', 'main');
    expect(status).toBe(0);
    const tests = /^coverage\/coverage: .*vitest\.mjs (.*)$/m.exec(output)?.[1];
    expect(tests).toMatch(/^related --run /);
    expect(tests).toContain('--coverage.reportsDirectory=.stats/coverage-changed');
    expect(tests).toContain('--coverage.include=src/lib/a.ts');
    expect(tests).toContain('--coverage.include=src/lib/low.ts');
    expect(output).toMatch(
      /check-coverage\.mjs --base main --only-changed --strict-baseline --report \.stats\/coverage-changed\//,
    );
    expect(output).toContain('NOT CHECKED: 1 of 2 browser test files');
    expect(output).toContain('website: left out, nothing it reads changed');
    expect(output).toContain('NOTHING RUN');
  });

  it('fails a change to the website when its packages are not there', () => {
    write('website/src/page.astro', 'text\n');
    expect(check('--since', 'main').output).toContain(
      'checks/website: FAILS: something the website reads changed: run `npm ci` in website/',
    );
    write('website/node_modules/x/package.json', '{}\n');
    write('.gitignore', 'node_modules/\n');
    expect(check('--since', 'main').output).toContain('checks/website: npm run verify');
  });

  it('says when the branch was not checked together with what its base got since', () => {
    commit('issue');
    expect(check('--since', 'main').output).not.toContain('together with');
    git('switch', '-q', 'main');
    write('src/lib/b.ts', 'export const b = 1;\n');
    commit('other');
    git('switch', '-q', 'issue');
    expect(check('--since', 'main').output).toContain(
      'NOT CHECKED: together with 1 commit(s) on main that this branch does not have',
    );
    git('merge', '-q', '--no-edit', 'main');
    expect(check('--since', 'main').output).not.toContain('together with');
  });
});
