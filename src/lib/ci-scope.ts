/**
 * What the CI workflow runs for a push or a pull request (docs/RELEASING.md, "What CI runs").
 * `scripts/ci-scope.mjs` gathers the facts with git and the GitHub API; a fact it cannot
 * establish counts as false or unknown, and then everything runs.
 *
 * - `checked`: the release merge on `main`. Its tree is the tree of its second parent, the
 *   release or hotfix branch, and CI succeeded for a push of that commit: the same files
 *   were checked already. Only the publish check runs.
 * - `docs`: only documentation changed since a commit CI succeeded for. The publish check
 *   and the checks on Ubuntu run (tests read FEATURES.md and the help); Windows, the browser
 *   tests and the server image do not.
 * - `full`: everything.
 */
export type CiScope = 'full' | 'docs' | 'checked';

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

/** Only documentation changed: at least one file, and every file a documentation file. */
export function onlyDocs(files: readonly string[] | undefined): boolean {
  return files !== undefined && files.length > 0 && files.every(isDocsFile);
}

export function ciScope(facts: CiFacts): CiScope {
  if (facts.branch === 'main' && facts.treeOfSecondParent && facts.secondParentChecked) {
    return 'checked';
  }
  if (onlyDocs(facts.changedFiles) && facts.beforeChecked) return 'docs';
  return 'full';
}
