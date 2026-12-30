/**
 * The shape of the workflows that decides how often a commit is checked (docs/RELEASING.md,
 * "What CI runs"): CI not on tags, the release on macOS with the same steps as CI's checks,
 * and every CI job but the publish check running everything when the scope is not known. And
 * what every workflow keeps to: actions pinned by a commit, no `pull_request_target`, nothing
 * of the event in a `run:` body, and its permissions named.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportName } from './browser-tests';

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
    // Except the audits (CI fails them from moderate up, the release from high up) and the
    // comment about them.
    const code = (lines: string[]) =>
      lines
        .filter((line) => !line.trimStart().startsWith('#'))
        .map((line) => line.replace('--audit-level=moderate', '--audit-level=high'));
    expect(code(steps(macos))).toEqual(code(checks));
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
    expect(jobs(ci)).toEqual([
      'scope',
      'publish',
      'checks',
      'server-image',
      'browser',
      'stats',
      'website',
    ]);
    for (const job of ['checks', 'server-image', 'browser']) {
      const lines = block(ci, `  ${job}`);
      expect(lines, job).toContain('    needs: scope');
      const condition = lines.find((line) => line.startsWith('    if: '));
      expect(condition, job).toContain('!cancelled()');
      expect(condition, job).toContain("needs.scope.outputs.scope != 'checked'");
      // A change of the website alone checks nothing of the extension or the server.
      expect(condition, job).toContain("needs.scope.outputs.scope != 'website'");
    }
    expect(block(ci, '  publish').join('\n')).not.toContain('needs:');
  });

  it('count the statistics on main from the reports of the checks, with nothing from npm', () => {
    const stats = block(ci, '  stats');
    expect(stats).toContain('    needs: [checks, browser]');
    // release.yml waits for a successful CI run: the statistics never fail it.
    expect(stats).toContain('    continue-on-error: true');
    expect(stats).toContain(
      "    if: ${{ !cancelled() && github.event_name == 'push' && github.ref == 'refs/heads/main' }}",
    );
    const text = stats.join('\n');
    expect(text).toContain('run: node scripts/stats.mjs');
    expect(text).not.toMatch(/npm (ci|install|run)/);
    // Reads the closed issues, writes nothing.
    expect(stats).toContain('      issues: read');
    expect(text).not.toContain(': write');
    // Both jobs leave their reports for it, on main only.
    for (const job of ['  checks', '  browser']) {
      const upload = block(ci, job).join('\n');
      expect(upload, job).toContain('name: stats-reports-');
      // Staged with their paths in the repository, so that the download puts them in place.
      expect(upload, job).toContain('cp --parents');
      expect(upload, job).toContain("github.ref == 'refs/heads/main'");
    }
  });

  it('run the browser tests in parts that together are all of them', () => {
    const lines = block(ci, '  browser');
    const text = lines.join('\n');
    const parts = /^ {8}part: \[([\d, ]+)\]$/m.exec(text)?.[1]?.split(', ').map(Number) ?? [];
    expect(parts.length).toBeGreaterThan(1);
    // 1, 2, …: with a gap (or a part left out by hand) files would run nowhere.
    expect(parts).toEqual(parts.map((_, i) => i + 1));
    expect(text).not.toMatch(/^ +(include|exclude):/m);
    expect(lines).toContain('      fail-fast: false');
    expect(text).not.toContain('continue-on-error');
    // The number of parts comes from the matrix, so that the two cannot differ.
    expect(lines).toContain(
      '      - run: npm run test:browser -- --shard ${{ matrix.part }}/${{ strategy.job-total }}',
    );
    // Two artifacts of one name would be an error, two reports of one name one report.
    expect(lines).toContain('          name: stats-reports-browser-${{ matrix.part }}');
    expect(text).toContain(
      `for file in .stats/${reportName({ index: 1, total: 2 }).split('1')[0]}*.xml`,
    );
  });

  it('check the coverage of the whole version on each push to a release or hotfix branch', () => {
    const step = block(ci, '  checks').join('\n');
    expect(step).toContain('release/* | hotfix/*)');
    expect(step).toContain('node scripts/check-coverage.mjs --base origin/main');
  });

  it('audit the runtime packages of the extension, the server and the website', () => {
    const audit = 'npm audit --omit=dev --audit-level=moderate';
    const checks = steps(block(ci, '  checks'));
    expect(checks).toContain(`      - run: ${audit}`);
    // The server is published as an image with its runtime packages.
    const server = checks.slice(checks.indexOf('      - name: Server'));
    const end = server.findIndex((line, at) => at > 0 && line.startsWith('      - '));
    expect(server.slice(0, end)).toContain(`          ${audit}`);
    expect(steps(block(ci, '  website'))).toContain(`      - run: ${audit}`);
    // On the tag an advisory published since the last green run must not stop the release for
    // a moderate finding: high and critical only.
    const tag = steps(block(release, '  macos')).join('\n');
    expect(tag).toContain('npm audit --omit=dev --audit-level=high');
    expect(tag).not.toContain('--audit-level=moderate');
  });

  it('check the website when the scope says so, or when the scope job failed', () => {
    const lines = block(ci, '  website');
    expect(lines).toContain('    needs: scope');
    // An empty output (the scope job failed) runs the website's checks too.
    expect(lines).toContain(
      "    if: ${{ !cancelled() && needs.scope.outputs.website != 'false' }}",
    );
    expect(block(ci, '  scope')).toContain('      website: ${{ steps.scope.outputs.website }}');
    // A pull request from a fork has no secrets: the website's checks need none.
    expect(lines.join('\n')).not.toContain('secrets.');
  });
});

describe('the website’s deploy', () => {
  const website = read('website.yml');
  const deploy = block(website, '  deploy');
  const text = deploy.join('\n');

  it('deploys QA from release branches and by hand, production from main only', () => {
    expect(block(website, 'on')).toContain("    branches: [main, 'release/**']");
    expect(block(website, 'on')).toContain('  workflow_dispatch:');
    const environment =
      "(github.ref == 'refs/heads/main' && inputs.target != 'qa') && 'production' || 'qa'";
    expect(deploy).toContain(`    environment: ${'${{'} ${environment} }}`);
    // Started by hand for production from another branch: it stops instead of deploying QA.
    expect(text).toContain('Production is deployed from main only');
  });

  it('passes the legal notice only as build secrets, never as an argument or into a cache', () => {
    const args = text.slice(text.indexOf('build-args: |'), text.indexOf('labels: |'));
    expect(args).toContain('REQUIRE_IMPRINT=');
    expect(args).toContain('IMPRINT_HASH=');
    expect(args).not.toMatch(/IMPRINT_(NAME|STREET|CITY|EMAIL)/);
    expect(text).toContain('secret-envs: |');
    expect(text).not.toContain('cache-from');
    expect(text).not.toContain('cache-to');
    expect(text).not.toContain('vars.IMPRINT');
    // Production fails without the legal notice.
    expect(args).toContain(
      "REQUIRE_IMPRINT=${{ env.TARGET == 'production' && 'true' || 'false' }}",
    );
  });

  it('reads the texts from the newest release tag for production, the branch for QA', () => {
    expect(text).toContain("TEXTS_FROM: ${{ env.TARGET == 'production' && 'release' || 'HEAD' }}");
    expect(deploy).toContain('          fetch-depth: 0');
  });

  it('may write packages and nothing else', () => {
    expect(block(website, 'permissions')).toEqual(['  contents: read']);
    expect(block(website, '    permissions')).toEqual([
      '      contents: read',
      '      packages: write',
    ]);
  });
});

/**
 * The bodies of the `run:` steps, one string each: a one-line `run: x`, or the lines of a
 * `run: |` block (indented deeper than the key).
 */
function runBodies(text: string): string[] {
  const lines = text.split('\n');
  const bodies: string[] = [];
  lines.forEach((line, at) => {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!match) return;
    const [, indent = '', rest = ''] = match;
    if (!/^[|>][-+]?\s*$/.test(rest)) {
      bodies.push(rest);
      return;
    }
    const body: string[] = [];
    for (const next of lines.slice(at + 1)) {
      if (next.trim() !== '' && (/^ */.exec(next)?.[0].length ?? 0) <= indent.length) break;
      body.push(next);
    }
    bodies.push(body.join('\n'));
  });
  return bodies;
}

describe('every workflow', () => {
  const names = readdirSync('.github/workflows').filter((name) => /\.ya?ml$/.test(name));
  const all = names.map((name) => [name, read(name)] as const);

  it('is read here, the server image’s too', () => {
    for (const name of ['ci.yml', 'release.yml', 'server-image.yml', 'website.yml']) {
      expect(names).toContain(name);
    }
  });

  it('pins every action by a commit', () => {
    for (const [name, text] of all) {
      const uses = text
        .split('\n')
        .map((line) => /^\s*(?:- )?uses:\s*(\S+)/.exec(line)?.[1])
        .filter((action) => action !== undefined);
      expect(uses.length, name).toBeGreaterThan(0);
      for (const action of uses) expect(action, name).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
  });

  it('has no pull_request_target trigger', () => {
    for (const [name, text] of all) expect(text, name).not.toContain('pull_request_target');
  });

  it('puts nothing of the event into a run body, only into env', () => {
    for (const [name, text] of all) {
      const bodies = runBodies(text);
      expect(bodies.length, name).toBeGreaterThan(0);
      for (const body of bodies) {
        expect(body, name).not.toMatch(/\$\{\{[^}]*github\.(event|head_ref)/);
      }
    }
  });

  it('names its permissions at the top', () => {
    for (const [name, text] of all) expect(text.split('\n'), name).toContain('permissions:');
  });
});

describe('runBodies', () => {
  it('reads one-line and block bodies', () => {
    const text = [
      'jobs:',
      '  a:',
      '    steps:',
      '      - run: npm ci',
      '      - name: Two',
      '        run: |',
      '          echo ${{ github.event.issue.title }}',
      '          npm test',
      '        env:',
      '          X: 1',
    ].join('\n');
    expect(runBodies(text)).toEqual([
      'npm ci',
      '          echo ${{ github.event.issue.title }}\n          npm test',
    ]);
  });
});

describe('the server image workflow', () => {
  const text = read('server-image.yml');
  const job = steps(block(text, '  image'));
  /** The lines of the step with this name. */
  const step = (name: string) => {
    const from = job.indexOf(`      - name: ${name}`);
    expect(from, name).toBeGreaterThanOrEqual(0);
    const next = job.slice(from + 1).findIndex((line) => line.startsWith('      - '));
    return job.slice(from, next < 0 ? undefined : from + 1 + next);
  };
  const BUILDS = "        if: steps.published.outputs.skip == 'false'";

  it('signs only the image the same run built and pushed', () => {
    expect(text.match(/uses: actions\/attest/g)).toHaveLength(1);
    const sign = step('Sign the build');
    expect(sign.join('\n')).toContain('uses: actions/attest-build-provenance@');
    expect(sign).toContain('          subject-digest: ${{ steps.push.outputs.digest }}');
    expect(sign).toContain(BUILDS);
  });

  it('pushes by digest, and gives the version its tag only after the signing', () => {
    const push = step('Build and push');
    expect(push).toContain('        id: push');
    expect(push).toContain(BUILDS);
    expect(push.join('\n')).toMatch(/outputs: type=image,.*push-by-digest=true,.*push=true/);
    expect(push.some((line) => /^ {10}(tags|push):/.test(line))).toBe(false);

    const order = ['Build and push', 'Sign the build', 'Tag the version', 'Move the tags'];
    const at = order.map((name) => job.findIndex((line) => line.includes(`- name: ${name}`)));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(step('Tag the version')).toContain(BUILDS);
    // Every look at the registry and every tag goes through the tested script.
    expect(runBodies(text).join('\n')).not.toMatch(/imagetools|docker (push|tag|buildx)/);
  });

  it('goes on after no failure', () => {
    expect(job.join('\n')).not.toMatch(/continue-on-error|always\(\)|failure\(\)|cancelled\(\)/);
  });

  it('builds only the commit the run belongs to, which the provenance names', () => {
    const on = block(text, 'on');
    expect(on).toContain('  workflow_dispatch:');
    expect(on.join('\n')).not.toContain('inputs');
    expect(text).not.toContain('inputs.');
    expect(job.filter((line) => line.includes('uses: actions/checkout@'))).toHaveLength(1);
    expect(job.some((line) => /^\s+ref:/.test(line))).toBe(false);
  });
});

describe('the website’s build', () => {
  it('takes the legal notice from build secrets, never from arguments', () => {
    const dockerfile = readFileSync('website/Dockerfile', 'utf8');
    for (const name of ['IMPRINT_NAME', 'IMPRINT_STREET', 'IMPRINT_CITY', 'IMPRINT_EMAIL']) {
      expect(dockerfile, name).toContain(`--mount=type=secret,id=${name},env=${name}`);
      expect(dockerfile, name).not.toContain(`ARG ${name}`);
    }
  });
});
