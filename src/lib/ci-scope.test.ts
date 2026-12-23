import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CiFacts,
  changedFilesCommand,
  ciScope,
  ciWebsite,
  isDocsFile,
  isWebsiteFile,
  onlyDocs,
  WEBSITE_FILES_TESTED_HERE,
} from './ci-scope.ts';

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

describe('isWebsiteFile', () => {
  it('takes the website folder only', () => {
    expect(isWebsiteFile('website/src/pages/en/index.astro')).toBe(true);
    expect(isWebsiteFile('website/README.md')).toBe(true);
    expect(isWebsiteFile('docs/PRIVACY.md')).toBe(false);
    expect(isWebsiteFile('src/lib/website-texts.ts')).toBe(false);
    expect(isWebsiteFile('scripts/screenshots/website.mjs')).toBe(false);
    // Read by a test here: a change of it runs the extension's checks too.
    expect(isWebsiteFile('website/Dockerfile')).toBe(false);
    expect(ciScope(facts({ changedFiles: ['website/Dockerfile'] }))).toBe('full');
    expect(isWebsiteFile('website/scripts/news-messages.mjs')).toBe(false);
    expect(ciScope(facts({ changedFiles: ['website/scripts/news-messages.mjs'] }))).toBe('full');
  });
});

describe('onlyDocs', () => {
  it('needs at least one file, all of them documentation or the website', () => {
    expect(onlyDocs(['docs/RELEASING.md', 'README.md'])).toBe(true);
    expect(onlyDocs(['docs/RELEASING.md', 'website/src/content/home.ts'])).toBe(true);
    expect(onlyDocs(['docs/RELEASING.md', 'CHANGELOG.md'])).toBe(false);
    expect(onlyDocs(['website/package.json', 'package.json'])).toBe(false);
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

  it('runs only the website’s checks when only the website changed after a checked commit', () => {
    const website = ['website/src/content/home.ts', 'website/package-lock.json'];
    expect(ciScope(facts({ changedFiles: website }))).toBe('website');
    expect(ciScope(facts({ changedFiles: website, beforeChecked: false }))).toBe('full');
  });

  it('runs the light checks for the website’s Markdown and for the website with documentation', () => {
    // The documentation tests read Markdown files, the website's too.
    expect(ciScope(facts({ changedFiles: ['website/README.md'] }))).toBe('docs');
    expect(ciScope(facts({ changedFiles: ['website/src/x.astro', 'docs/PRIVACY.md'] }))).toBe(
      'docs',
    );
    expect(ciScope(facts({ changedFiles: ['website/src/x.astro', 'src/lib/x.ts'] }))).toBe('full');
  });

  it('runs everything for documentation when the commit before is not known to be checked', () => {
    expect(ciScope(facts({ changedFiles: ['docs/FEATURES.md'], beforeChecked: false }))).toBe(
      'full',
    );
    expect(ciScope(facts({ changedFiles: undefined }))).toBe('full');
    expect(ciScope(facts({ changedFiles: [] }))).toBe('full');
  });
});

describe('ciWebsite', () => {
  it('checks the website when something it reads changed', () => {
    for (const file of [
      'website/src/pages/en/index.astro',
      'docs/PRIVACY.de.md',
      'src/lib/i18n/GLOSSARY.md',
      '.github/workflows/ci.yml',
    ]) {
      const changed = facts({ changedFiles: ['src/lib/tree/tree.ts', file] });
      expect(ciWebsite(changed, ciScope(changed)), file).toBe(true);
    }
  });

  it('leaves the website out when nothing it reads changed', () => {
    const changed = facts({ changedFiles: ['src/lib/tree/tree.ts', 'docs/RELEASING.md'] });
    expect(ciWebsite(changed, 'full')).toBe(false);
  });

  it('checks the website after a commit that is not known to be checked', () => {
    // Its check failed or was cancelled for the commit before, and this push changes nothing
    // it reads: without it the run would look green.
    const next = facts({ changedFiles: ['src/lib/tree/tree.ts'], beforeChecked: false });
    expect(ciWebsite(next, ciScope(next))).toBe(true);
    const request = facts({ ...next, branch: undefined });
    expect(ciWebsite(request, ciScope(request))).toBe(true);
  });

  it('checks the website when the changes are not known', () => {
    expect(ciWebsite(facts({ changedFiles: undefined }), 'full')).toBe(true);
  });

  it('leaves it out for the release merge, checked on the release branch', () => {
    const merge = facts({
      branch: 'main',
      treeOfSecondParent: true,
      secondParentChecked: true,
      changedFiles: ['website/src/content/home.ts'],
      // Not asked for the release merge, and it does not matter.
      beforeChecked: false,
    });
    expect(ciWebsite(merge, ciScope(merge))).toBe(false);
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

// The website scope runs no check of the extension or the server. That holds only while none
// of them reads a file under website/ other than its Markdown (which makes the run `docs`):
// the sources zip and the tools leave the folder out. When this fails, something there reads
// the website: let it read only Markdown, or make ciScope run its check for such a change.
describe('what the website scope skips reads nothing of the website', () => {
  it('neither the tests, the browser tests, the scripts nor the server', () => {
    const own = new Set([
      // The rules of the scope and of what the website reads, and their tests.
      'src/lib/ci-scope.ts',
      'src/lib/ci-scope.test.ts',
      'src/lib/website-texts.ts',
      // What must never be in the sources zip or pushed: names, not reads.
      'src/lib/publish-check.ts',
      'src/lib/publish-check.test.ts',
      // The statistics sort code by its folder: names, not reads; they are no check.
      'src/lib/stats.ts',
      'src/lib/stats.test.ts',
      // Runs the website's own checks among the release checks on the maintainer's machine;
      // no CI job runs it.
      'scripts/check-release.mjs',
      // Its test: files of a small repository it makes itself.
      'src/lib/check-release.test.ts',
    ]);
    // Lines that only name a file of the website, as data of a test: what it may read is
    // checked line by line, not left out as a whole.
    const namesOnly = new Map([
      [
        'src/lib/website-texts.test.ts',
        [
          // The note the texts script writes into a page.
          `'<!-- docs/PRIVACY.md from v1.1.0, written by "npm run texts" (website/scripts/texts.mjs). ' +`,
          // Changed files and deploy paths.
          "'website/src/pages/en/index.astro',",
          "'website/package-lock.json',",
          "'website/**',",
        ],
      ],
      [
        // Imports of files a build of the website writes: known as not found, not read.
        'src/lib/mutate-check.test.ts',
        [
          "'website/src/content/news.ts ./news.json',",
          "'website/src/lib/stats.ts ../content/stats/history.json',",
        ],
      ],
      [
        // Links the website's packages into its copies of the tree; reads nothing of them.
        'scripts/mutate.mjs',
        ["const LINKED = ['server/node_modules', 'website/node_modules'];"],
      ],
    ]);
    const files = [
      ...filesBelow('src'),
      ...filesBelow('tests'),
      ...filesBelow('server/src'),
      ...filesBelow('eslint-rules'),
      ...readdirSync('scripts')
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => `scripts/${name}`),
      // wxt.config.ts names the folder only to leave it out of the sources zip.
      'vitest.config.ts',
    ].filter((file) => /\.(ts|mjs|js|svelte)$/.test(file) && !own.has(file));
    expect(files.length).toBeGreaterThan(100);
    const reading = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\/?\*|#)/.test(line))
        .filter((line) => /\bwebsite\/(?![\w./-]*\.md\b)/.test(line))
        // The files the scope counts as not the website's alone.
        .filter((line) => !WEBSITE_FILES_TESTED_HERE.some((tested) => line.includes(tested)))
        .filter((line) => !namesOnly.get(file)?.includes(line.trim()))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(reading).toEqual([]);
  });
});
