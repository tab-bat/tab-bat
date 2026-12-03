import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CiFacts, changedFilesCommand, ciScope, isDocsFile, onlyDocs } from './ci-scope.ts';

const facts = (over: Partial<CiFacts> = {}): CiFacts => ({
  branch: 'release/1.1.0',
  treeOfSecondParent: false,
  secondParentChecked: false,
  changedFiles: ['src/lib/tree/tree.ts'],
  beforeChecked: true,
  ...over,
});

describe('isDocsFile', () => {
  it('takes the docs folder and Markdown anywhere', () => {
    expect(isDocsFile('docs/FEATURES.md')).toBe(true);
    expect(isDocsFile('docs/store/screenshot.png')).toBe(true);
    expect(isDocsFile('README.md')).toBe(true);
    expect(isDocsFile('server/README.md')).toBe(true);
  });

  it('leaves out the changelog, .github and code', () => {
    expect(isDocsFile('CHANGELOG.md')).toBe(false);
    expect(isDocsFile('.github/pull_request_template.md')).toBe(false);
    expect(isDocsFile('.github/workflows/ci.yml')).toBe(false);
    expect(isDocsFile('src/lib/ci-scope.ts')).toBe(false);
    expect(isDocsFile('package.json')).toBe(false);
    expect(isDocsFile('docs.ts')).toBe(false);
  });
});

describe('onlyDocs', () => {
  it('needs at least one file, all of them documentation', () => {
    expect(onlyDocs(['docs/RELEASING.md', 'README.md'])).toBe(true);
    expect(onlyDocs(['docs/RELEASING.md', 'CHANGELOG.md'])).toBe(false);
    expect(onlyDocs([])).toBe(false);
    expect(onlyDocs(undefined)).toBe(false);
  });
});

describe('ciScope', () => {
  it('runs everything for a change of code', () => {
    expect(ciScope(facts())).toBe('full');
  });

  it('runs only the publish check for the release merge on main', () => {
    const merge = facts({ branch: 'main', treeOfSecondParent: true, secondParentChecked: true });
    expect(ciScope(merge)).toBe('checked');
  });

  it('runs everything for a merge on main that is not known to be checked', () => {
    // CI for the release branch failed, was cancelled, is still running or cannot be asked.
    expect(ciScope(facts({ branch: 'main', treeOfSecondParent: true }))).toBe('full');
    // The merge changed something: its tree is not the release branch's.
    expect(ciScope(facts({ branch: 'main', secondParentChecked: true }))).toBe('full');
  });

  it('runs everything for a checked merge that is not on main', () => {
    const pr = facts({ branch: undefined, treeOfSecondParent: true, secondParentChecked: true });
    expect(ciScope(pr)).toBe('full');
    const release = facts({ treeOfSecondParent: true, secondParentChecked: true });
    expect(ciScope(release)).toBe('full');
  });

  it('runs the light checks when only documentation changed after a checked commit', () => {
    expect(ciScope(facts({ changedFiles: ['docs/FEATURES.md'] }))).toBe('docs');
    expect(ciScope(facts({ branch: undefined, changedFiles: ['README.md'] }))).toBe('docs');
  });

  it('runs everything for documentation when the commit before is not known to be checked', () => {
    expect(ciScope(facts({ changedFiles: ['docs/FEATURES.md'], beforeChecked: false }))).toBe(
      'full',
    );
    expect(ciScope(facts({ changedFiles: undefined }))).toBe('full');
    expect(ciScope(facts({ changedFiles: [] }))).toBe('full');
  });
});

describe('the changed files', () => {
  it('count a code file renamed into docs/ as a change of code', () => {
    const repo = mkdtempSync(join(tmpdir(), 'tab-bat-ci-scope-'));
    // Rename detection on, as git has it by default, whatever this machine's settings say.
    const run = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.com',
          '-c',
          'diff.renames=true',
          ...args,
        ],
        { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      ).trim();
    try {
      run('init', '-q');
      mkdirSync(join(repo, 'scripts'));
      writeFileSync(join(repo, 'scripts/tool.mjs'), 'export const tool = 1;\n');
      run('add', '.');
      run('commit', '-q', '-m', 'first');
      const before = run('rev-parse', 'HEAD');
      mkdirSync(join(repo, 'docs'));
      run('mv', 'scripts/tool.mjs', 'docs/tool.md');
      run('commit', '-q', '-m', 'renamed');
      const files = run(...changedFilesCommand(before))
        .split('\n')
        .filter(Boolean);
      expect(files.sort()).toEqual(['docs/tool.md', 'scripts/tool.mjs']);
      expect(onlyDocs(files)).toBe(false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('are gathered by the script with that command', () => {
    expect(readFileSync('scripts/ci-scope.mjs', 'utf8')).toContain(
      'git(...changedFilesCommand(before))',
    );
  });
});

/** Every file below a folder, as paths with forward slashes. */
function filesBelow(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).replaceAll('\\', '/'));
}

// Decided (#193): the documentation scope goes by name (`docs/`, `*.md`), not by what reads a
// file. That holds only while what the scope skips reads none of them: the browser tests and
// the server image. When this fails, something there reads documentation: make isDocsFile
// leave that file out, or let the documentation scope run what reads it.
describe('what the documentation scope skips reads no documentation', () => {
  it('neither the browser tests nor the server image', () => {
    const files = [
      ...filesBelow('tests/browser'),
      'server/Dockerfile',
      ...filesBelow('server/src').filter((file) => !file.includes('.test.')),
    ];
    expect(files.length).toBeGreaterThan(10);
    const reading = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        // Comments may name a document; code and instructions may not.
        .filter((line) => !/^\s*(\/\/|\/?\*|#)/.test(line))
        .filter((line) => /\bdocs\/|\.md\b/.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(reading).toEqual([]);
  });
});
