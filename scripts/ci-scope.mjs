/**
 * The first job of the CI workflow: decides what the run checks and writes `scope=full`,
 * `docs`, `website` or `checked`, and `website=true` or `false` (whether the website's checks
 * run), to the job's outputs. The rules are in `src/lib/ci-scope.ts`, with their tests; this
 * script only gathers the facts, with git (the whole history is checked out) and the GitHub
 * API (`GITHUB_TOKEN` with `actions: read`). Whatever it cannot find out counts as not
 * checked, and then everything runs.
 *
 *   BEFORE=<push's before or pull request's base> node scripts/ci-scope.mjs
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { changedFilesCommand, ciScope, ciWebsite } from '../src/lib/ci-scope.ts';

const env = process.env;

/** The output of a git command, or undefined when it fails. */
function git(...args) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

/** The address of a successful CI run for a push of the commit, or undefined. */
async function checkedRun(sha) {
  const api = env.GITHUB_API_URL ?? 'https://api.github.com';
  const url =
    `${api}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs` +
    `?head_sha=${sha}&event=push&status=success&per_page=1`;
  try {
    const response = await fetch(url, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
      },
    });
    if (!response.ok) {
      console.log(
        `::warning::CI runs of ${sha} not readable (${response.status}): everything runs.`,
      );
      return undefined;
    }
    const body = await response.json();
    return body.workflow_runs?.[0]?.html_url;
  } catch (error) {
    console.log(`::warning::CI runs of ${sha} not readable (${error}): everything runs.`);
    return undefined;
  }
}

async function scope() {
  const branch = env.GITHUB_EVENT_NAME === 'push' ? env.GITHUB_REF_NAME : undefined;

  // The release merge: on main, a merge commit with the tree of its second parent.
  const secondParent = git('rev-parse', '--verify', '--quiet', 'HEAD^2');
  const treeOfSecondParent =
    secondParent !== undefined &&
    git('rev-parse', 'HEAD^{tree}') === git('rev-parse', `${secondParent}^{tree}`);
  const secondParentRun =
    branch === 'main' && treeOfSecondParent ? await checkedRun(secondParent) : undefined;

  // The changed files: a new branch has no "before"; after a force push the old commit is
  // not in the history any more. Then they are not known.
  const before = env.BEFORE ?? '';
  const known =
    before !== '' &&
    !/^0+$/.test(before) &&
    git('merge-base', '--is-ancestor', before, 'HEAD') !== undefined;
  const diff = known ? git(...changedFilesCommand(before)) : undefined;
  const changedFiles = diff === undefined ? undefined : diff.split('\n').filter(Boolean);
  // Asked for every change but the checked release merge, which needs no commit before: the
  // website's checks run unless it was checked (a pull request's base: by its own push).
  const beforeRun = known && secondParentRun === undefined ? await checkedRun(before) : undefined;

  const facts = {
    branch,
    treeOfSecondParent,
    secondParentChecked: secondParentRun !== undefined,
    changedFiles,
    beforeChecked: beforeRun !== undefined,
  };
  const result = ciScope(facts);
  const website = ciWebsite(facts, result);
  if (result === 'checked') {
    console.log(
      `::notice::The release merge: the same files as ${secondParent}, checked in ${secondParentRun}. Only the publish check runs.`,
    );
  } else if (result === 'website') {
    console.log(
      `::notice::Only the website changed since ${before}, checked in ${beforeRun}: only its checks and the publish check run.`,
    );
  } else if (result === 'docs') {
    console.log(
      `::notice::Only documentation changed since ${before}, checked in ${beforeRun}: no Windows, browser tests or server image.`,
    );
  } else {
    console.log('Everything runs.');
  }
  console.log(
    website
      ? 'The website is checked.'
      : 'The website is not checked: nothing it reads changed, or the release merge.',
  );
  return { result, website };
}

let outputs = { result: 'full', website: true };
try {
  outputs = await scope();
} catch (error) {
  console.log(`::warning::The scope could not be decided (${error}): everything runs.`);
}
const lines = `scope=${outputs.result}\nwebsite=${outputs.website}\n`;
if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, lines);
else console.log(lines.trim());
