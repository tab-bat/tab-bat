import { isWebsiteInput } from './website-texts.ts';

/**
 * What the CI workflow runs for a push or a pull request (docs/RELEASING.md, "What CI runs").
 * `scripts/ci-scope.mjs` gathers the facts with git and the GitHub API; a fact it cannot
 * establish counts as false or unknown, and then everything runs.
 *
 * - `checked`: the release merge on `main`. Its tree is the tree of its second parent, the
 *   release or hotfix branch, and CI succeeded for a push of that commit: the same files
 *   were checked already. Only the publish check runs.
 * - `website`: only the website changed since a commit CI succeeded for, none of its Markdown
 *   files (the documentation tests read those). The publish check and the website's checks
 *   run; nothing of the extension or the server does.
 * - `docs`: only documentation and the website changed since a commit CI succeeded for. The
 *   publish check and the checks on Ubuntu run (tests read FEATURES.md and the help); Windows,
 *   the browser tests and the server image do not.
 * - `full`: everything.
 *
 * Besides the scope, `ciWebsite` says whether the website's checks run: when something they
 * read changed, when the changes are not known, or when CI has not succeeded for the commit
 * before; not for the release merge.
 */
export type CiScope = 'full' | 'docs' | 'website' | 'checked';

export interface CiFacts {
  /** The branch of a push (`main`); undefined for a pull request. */
  branch: string | undefined;
  /** The commit is a merge whose tree is the tree of its second parent. */
  treeOfSecondParent: boolean;
  /** CI succeeded for a push of the second parent. */
  secondParentChecked: boolean;
  /**
   * The files changed since the commit before (the push's "before", the pull request's
   * base); undefined when that commit is not known (a new branch, a force push).
   */
  changedFiles: readonly string[] | undefined;
  /** CI succeeded for a push of the commit before. */
  beforeChecked: boolean;
}

/**
 * A documentation file: under `docs/` or Markdown anywhere. Not the changelog (the release
 * notes and the server's version tests read it) and nothing under `.github/` (workflows,
 * templates).
 */
export function isDocsFile(path: string): boolean {
  if (path === 'CHANGELOG.md' || path.startsWith('.github/')) return false;
  return path.startsWith('docs/') || path.endsWith('.md');
}

/**
 * The git command for the files changed since `before`. Without rename detection: a code file
 * renamed into `docs/` then shows its old name too, and the change is not documentation alone.
 */
export function changedFilesCommand(before: string): string[] {
  return ['diff', '--no-renames', '--name-only', before, 'HEAD'];
}

/**
 * Files of the website that tests here read: `workflows.test.ts` holds the Dockerfile to taking
 * the legal notice as build secrets only, `node-version.test.ts` both to the Node version of
 * the rest, and `website-texts.test.ts` runs the script that reads the news. A change of one
 * is not the website's alone.
 */
export const WEBSITE_FILES_TESTED_HERE: readonly string[] = [
  'website/Dockerfile',
  'website/package.json',
  'website/scripts/news-messages.mjs',
];

/** A file of the website, which the extension's checks leave out (decision 0022). */
export function isWebsiteFile(path: string): boolean {
  return path.startsWith('website/') && !WEBSITE_FILES_TESTED_HERE.includes(path);
}

/**
 * Only documentation and the website changed: at least one file, and every file one of them.
 * Then the commit before decides whether the run can be narrowed (`ciScope`).
 */
export function onlyDocs(files: readonly string[] | undefined): boolean {
  return (
    files !== undefined &&
    files.length > 0 &&
    files.every((file) => isDocsFile(file) || isWebsiteFile(file))
  );
}

export function ciScope(facts: CiFacts): CiScope {
  if (facts.branch === 'main' && facts.treeOfSecondParent && facts.secondParentChecked) {
    return 'checked';
  }
  if (onlyDocs(facts.changedFiles) && facts.beforeChecked) {
    const files = facts.changedFiles ?? [];
    return files.every((file) => isWebsiteFile(file) && !isDocsFile(file)) ? 'website' : 'docs';
  }
  return 'full';
}

/**
 * Whether the website's checks run: not for the release merge (its files were checked on the
 * release branch), and otherwise when a file they read changed, the changes are not known, or
 * CI has not succeeded for the commit before. Without that last one, a failed or cancelled
 * website check would be left behind by the next push, whose run would look green.
 */
export function ciWebsite(facts: CiFacts, scope: CiScope): boolean {
  if (scope === 'checked') return false;
  if (!facts.beforeChecked) return true;
  return facts.changedFiles === undefined || facts.changedFiles.some(isWebsiteInput);
}
