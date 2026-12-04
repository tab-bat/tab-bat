/**
 * The shape of the workflows that decides how often a commit is checked (docs/RELEASING.md,
 * "What CI runs"): CI not on tags, the release on macOS with the same steps as CI's checks,
 * and every CI job but the publish check running everything when the scope is not known.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

/** The lines of a top-level section (`on`) or of a job (`  checks`), without comments. */
function block(text: string, header: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf(`${header}:`);
  expect(start, header).toBeGreaterThanOrEqual(0);
  const indent = /^ */.exec(header)?.[0].length ?? 0;
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && (/^ */.exec(line)?.[0].length ?? 0) <= indent) break;
    if (line.trim() !== '' && !line.trim().startsWith('#')) out.push(line);
  }
  return out;
}

/** The steps of a job, from `steps:` on, up to the step named `until` if given. */
function steps(job: string[], until?: string): string[] {
  const from = job.findIndex((line) => line.trim() === 'steps:');
  const all = job.slice(from + 1);
  const end = until === undefined ? -1 : all.findIndex((line) => line.includes(`name: ${until}`));
  return end < 0 ? all : all.slice(0, end);
}

/** The names of the jobs of a workflow. */
function jobs(text: string): string[] {
  return block(text, 'jobs')
    .map((line) => /^ {2}([\w-]+):$/.exec(line)?.[1])
    .filter((name) => name !== undefined);
}

describe('the workflows', () => {
  const ci = read('ci.yml');
  const release = read('release.yml');

  it('run CI for branches and pull requests, not for tags', () => {
    const on = block(ci, 'on').join('\n');
    expect(on).toContain('pull_request');
    expect(on).toContain("branches: [main, 'release/**', 'hotfix/**']");
    expect(on).not.toContain('tags');
  });

  it('check on macOS in the release with the steps of CI’s checks', () => {
    const checks = steps(block(ci, '  checks'), 'Coverage of changed files');
    const macos = block(release, '  macos');
    expect(macos).toContain('    runs-on: macos-latest');
    expect(steps(macos)).toEqual(checks);
    expect(checks.join('\n')).toContain('npm run coverage');
  });

  it('make the release only after CI succeeded, macOS and the packages', () => {
    expect(block(release, '  release')).toContain('    needs: [checked, macos, build]');
    for (const job of ['  macos', '  build']) {
      expect(block(release, job), job).toContain('    needs: checked');
    }
  });

  it('run the macOS checks by hand before the tag, and release only for a pushed tag', () => {
    // #179: the tag must not be the first run of the macOS job.
    expect(block(release, 'on')).toContain('  workflow_dispatch:');
    for (const job of ['  checked', '  build']) {
      expect(block(release, job), job).toContain("    if: github.event_name == 'push'");
    }
    expect(block(release, '  release')).toContain(
      "    if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')",
    );
    const macos = block(release, '  macos').find((line) => line.startsWith('    if: '));
    expect(macos).toContain('!cancelled()');
    expect(macos).toContain("needs.checked.result == 'success'");
    expect(macos).toContain("github.event_name == 'workflow_dispatch'");
  });

  it('give the jobs that can hang a time limit below GitHub’s six hours', () => {
    const limited = [
      [ci, '  checks'],
      [ci, '  browser'],
      [release, '  checked'],
      [release, '  macos'],
    ] as const;
    for (const [workflow, job] of limited) {
      const line = block(workflow, job).find((entry) => entry.startsWith('    timeout-minutes: '));
      expect(line, job).toBeDefined();
      expect(Number(line!.split(': ')[1]), job).toBeLessThanOrEqual(120);
    }
  });

  it('run every CI job but the publish check after the scope, also when it failed', () => {
    expect(jobs(ci)).toEqual(['scope', 'publish', 'checks', 'server-image', 'browser']);
    for (const job of ['checks', 'server-image', 'browser']) {
      const lines = block(ci, `  ${job}`);
      expect(lines, job).toContain('    needs: scope');
      const condition = lines.find((line) => line.startsWith('    if: '));
      expect(condition, job).toContain('!cancelled()');
      expect(condition, job).toContain("needs.scope.outputs.scope != 'checked'");
    }
    expect(block(ci, '  publish').join('\n')).not.toContain('needs:');
  });
});
