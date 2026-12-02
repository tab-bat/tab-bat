import { describe, expect, it } from 'vitest';
import { type CiFacts, ciScope, isDocsFile, onlyDocs } from './ci-scope.ts';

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
