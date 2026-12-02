/**
 * The server has a semantic version of its own (decision 0012), reported as `release` in
 * /v1/health and used as the image's version. A change of the server is a changelog line that
 * names its new version: "- The Tab-Bat server 1.1.0: …". The version in server/package.json is
 * the newest version such a line names, so that raising it and saying why go together. Lines
 * about the server without a version ("Server: …") are from before 1.0.0, when it followed the
 * releases of the extension; after that they are a mistake.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = join(import.meta.dirname, '..');

/** The version the server had when it was first published. */
const FIRST_PUBLISHED = '1.0.0';

/** A version as numbers, for comparing: "0.48.10" → [0, 48, 10]. */
function parts(version: string): number[] {
  return version.split('.').map(Number);
}

function compare(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** "- The Tab-Bat server 1.1.0: …" (also "Tab-Bat server 1.1.0:", "Server 1.1.0:"). */
const NAMED_LINE = /^- (?:The )?(?:Tab-Bat )?[Ss]erver (\d+\.\d+\.\d+):/;
/** A line about the server without its version, as before 1.0.0. */
const UNNAMED_LINE = /^- (?:The )?(?:Tab-Bat )?[Ss]erver:/;

interface ServerLines {
  /** The newest server version a line names. */
  newest: string | undefined;
  /** Lines about the server without a version, under a release of 1.0.0 or later. */
  unnamed: string[];
}

/**
 * The server versions the changelog names, and the lines that should name one. A heading names
 * a release or a range of releases ("0.37.1 to 0.37.15"); the last one counts.
 */
function serverLines(changelog: string): ServerLines {
  let release: string | undefined;
  let newest: string | undefined;
  const unnamed: string[] = [];
  for (const line of changelog.split(/\r?\n/)) {
    // "## Unreleased" collects what the next release brings, which comes after 1.0.0.
    const heading = /^## (?:(?:[\d.]+ to )?(\d+\.\d+\.\d+)\b|Unreleased\s*$)/.exec(line);
    if (heading) {
      release = heading[1] ?? 'Unreleased';
      continue;
    }
    const named = NAMED_LINE.exec(line)?.[1];
    const afterFirst = release === 'Unreleased' || (release && compare(release, '1.0.0') >= 0);
    if (named) {
      if (newest === undefined || compare(named, newest) > 0) newest = named;
    } else if (afterFirst && UNNAMED_LINE.test(line)) {
      unnamed.push(`${release}: ${line}`);
    }
  }
  return { newest, unnamed };
}

describe('server version', () => {
  it('reads the server versions the changelog names', () => {
    const changelog = [
      '# Changelog',
      '## 1.3.0 – 2026-12-20',
      '- The tree: a fix. The server 2.0.0 is mentioned here, not first.',
      '## 1.2.0 – 2026-12-10',
      '- The Tab-Bat server 1.1.0: backups.',
      '## 1.1.0 – 2026-12-05',
      '- Server 1.0.1: a fix.',
      '## 0.37.1 to 0.37.15 – 2026-10-01',
      '- Server: older, without a version.',
    ].join('\n');
    assert.deepEqual(serverLines(changelog), { newest: '1.1.0', unnamed: [] });
    assert.deepEqual(serverLines('## 1.1.0\n- The Tab-Bat server: no version'), {
      newest: undefined,
      unnamed: ['1.1.0: - The Tab-Bat server: no version'],
    });
    assert.deepEqual(serverLines('## Unreleased\n- Server 1.0.1: a fix.\n- Server: no version'), {
      newest: '1.0.1',
      unnamed: ['Unreleased: - Server: no version'],
    });
    assert.ok(compare('0.48.10', '0.48.9') > 0 && compare('1.0', '1.0.0') === 0);
  });

  it('is the newest version the changelog names, and every line names one', () => {
    const pkg = JSON.parse(readFileSync(join(SERVER, 'package.json'), 'utf8')) as {
      version: string;
    };
    const lock = JSON.parse(readFileSync(join(SERVER, 'package-lock.json'), 'utf8')) as {
      version: string;
      packages: Record<string, { version?: string }>;
    };
    assert.equal(lock.version, pkg.version, 'run npm install --package-lock-only in server/');
    assert.equal(lock.packages['']?.version, pkg.version);
    const { newest, unnamed } = serverLines(
      readFileSync(join(SERVER, '..', 'CHANGELOG.md'), 'utf8'),
    );
    assert.deepEqual(unnamed, [], 'a changelog line about the server names its new version');
    assert.equal(
      pkg.version,
      newest ?? FIRST_PUBLISHED,
      `server/package.json says ${pkg.version}; the newest server version in the changelog is ${newest ?? 'none'}`,
    );
  });
});
